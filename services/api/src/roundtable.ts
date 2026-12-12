import {profiles,addProfile,availablePlugins} from '../../orchestrator/src/round-custom.js';
import {catalog,invoke,providers,cleanError} from '../../orchestrator/src/round-providers.js';
import type {FastifyInstance} from 'fastify';
import {randomUUID} from 'node:crypto';
import type {Store} from '../../../packages/database/src/index.js';
import {redact} from '../../codex-adapter/src/index.js';
export function registerRoundtables(app:FastifyInstance,db:Store){

 const registered=(p:string)=>providers.includes(p)||profiles().some(x=>x.id===p);
 app.get('/api/roundtable/agents',async(_,reply)=>{
  try{return {plugins:availablePlugins(),agents:profiles().map(r=>({id:r.id,channel:r.plugin?'自定义插件':'兼容 API'}))}}catch(e){return reply.code(400).send({message:'请检查 config/roundtable.local.json 格式及重复名称'})}
 });
 app.post<{Body:{id?:string;url?:string;keyEnv?:string;plugin?:string}}>('/api/roundtable/agents',async(req,reply)=>{
  const {id,url,keyEnv,plugin}=req.body||{};
  if(typeof id!=='string'||(typeof plugin!=='string'&&typeof url!=='string'))
   return reply.code(400).send({message:'请填写名称与接入方式'});
  try{
   const agent=addProfile(plugin?{id:id.trim(),plugin}:{id:id.trim(),url,keyEnv:keyEnv||undefined});
   return reply.code(201).send(agent);
  }catch(e){return reply.code(400).send({message:e instanceof TypeError?'请检查 API 根地址':cleanError(e)})}
 });
 const catalogs=new Map<string,{at:number;items:Promise<string[]>}>();
 app.get<{Params:{provider:string}}>('/api/roundtable/models/:provider',async(req,reply)=>{
  const p=req.params.provider;
  if(!registered(p))return reply.code(400).send({message:'未知平台'});
  try{
   let item=catalogs.get(p);
   if(!item||Date.now()-item.at>300000){item={at:Date.now(),items:catalog(p)};catalogs.set(p,item)}
   return {models:await item.items};
  }catch(e){catalogs.delete(p);return reply.code(503).send({message:cleanError(e)})}
 });
 let pending=0;
 app.post<{Body:{provider:string;model:string}}>('/api/roundtable/probe',async(req,reply)=>{
  const {provider,model}=req.body||{};
  if(typeof provider!=='string'||!registered(provider)||typeof model!=='string'||!/^[a-zA-Z0-9_./:@+-]{1,160}$/.test(model)||pending>=12)
   return reply.code(400).send({message:'模型标识无效或测试并发过多'});
  const id=randomUUID(),created=Date.now();
  pending++;
  try{
   const result=await invoke({provider,model},'连接检查。仅输出英文 OK，不要其他文字。',new AbortController().signal,60000);
   if(!/^ok[.!。！]?$/i.test(result.text.trim()))throw Error('未收到预期的 OK 回执');
   const {actual,first_ms,total_ms}=result;
   db.run('INSERT INTO roundtable_probes VALUES(?,?,?,?,?,?,?,NULL)',id,provider,model,created,first_ms,total_ms,actual);
   return {id,provider,model,actual,first_ms,total_ms,created};
  }catch(e){return reply.code(422).send({message:cleanError(e)})}finally{pending--}
 });
 app.get<{Querystring:{id?:string}}>('/api/roundtable',async(req)=>{
  const list=db.all('SELECT id,topic,status,created FROM roundtables ORDER BY created DESC');
  const room=db.get('SELECT * FROM roundtables WHERE id=?',req.query.id||list[0]?.id||'');
  const members=room?db.all('SELECT s.*,p.provider,p.model,p.actual,p.first_ms,p.total_ms FROM roundtable_seats s JOIN roundtable_probes p ON s.probe=p.id WHERE room=? ORDER BY seat',room.id):[];
  return {list,room,members,turns:room?db.all('SELECT phase,seat,body,score,created FROM roundtable_turns WHERE room=? ORDER BY phase,created',room.id):[]};
 });
 app.post<{Body:{probes?:string[],timeout?:number,minutes?:number,mixed?:boolean,topic?:string,seats?:number,id?:string,action?:string,note?:string}}>('/api/roundtable',async(req,reply)=>{
  const {topic,seats=4,id,action,note}=req.body||{};
  const busy=db.get("SELECT id FROM roundtables WHERE status='running'");
  if(!id&&typeof topic==='string'&&topic.trim()&&topic.length<=2000&&!busy){
   const {probes,timeout=60,minutes=20}=req.body;
   if(!Array.isArray(probes)||probes.length<2||probes.length>12||new Set(probes).size!==probes.length||
    ![20,30,60,90,120].includes(timeout)||![5,10,20,30,60].includes(minutes)||
    !probes.every(v=>typeof v==='string'&&db.get('SELECT id FROM roundtable_probes WHERE id=? AND created>? AND error IS NULL AND first_ms>0',v,Date.now()-1800000)))
    return reply.code(400).send({message:'请勾选 2 至 12 个在近 30 分钟通过测试的席位'});
   const key=randomUUID();
   db.sqlite.exec('BEGIN IMMEDIATE');
   try{
    db.run("INSERT INTO roundtables(id,topic,seats,status,created,deadline,mixed) VALUES(?,?,?,'running',?,?,?)",key,redact(topic.trim()),probes.length,Date.now(),Date.now()+minutes*60000,Number(new Set(probes.map(v=>db.get('SELECT provider FROM roundtable_probes WHERE id=?',v)?.provider)).size>1));
    probes.forEach((v,i)=>db.run("INSERT INTO roundtable_seats(room,seat,probe,timeout,state,phase) VALUES(?,?,?,?,'ready',0)",key,'ABCDEFGHIJKL'[i],v,timeout));
    db.sqlite.exec('COMMIT');
   }catch(e){db.sqlite.exec('ROLLBACK');throw e}
   return {id:key};
  }
  if(typeof id==='string'){
   const room=db.get('SELECT * FROM roundtables WHERE id=?',id);
   if(room?.status==='paused'&&action==='resume'&&!busy){
    db.run("UPDATE roundtable_seats SET state='ready',reason=NULL WHERE room=? AND state='left'",id);db.run("UPDATE roundtables SET status='running',error=NULL,deadline=? WHERE id=?",Date.now()+1200000,id);return {id};
   }
   if(room?.status==='running'){
    if(action==='finish')db.run('UPDATE roundtables SET finish=1 WHERE id=?',id);
    else if(action==='cancel')db.run("UPDATE roundtables SET status='cancelled' WHERE id=?",id);
    else if(action==='note'&&!room.finish&&typeof note==='string'&&note.trim()&&note.length+room.note.length<=2000&&!db.get('SELECT 1 FROM roundtable_turns WHERE room=? AND phase=3',id))db.run("UPDATE roundtables SET note=note||? WHERE id=?",redact('\n'+note.trim()),id);
    else return reply.code(400).send({message:'无法补充，已进入总结或超过字数限制'});
    return {id};
   }
  }
  return reply.code(409).send({message:busy?'请先结束当前圆桌':'议题或当前状态无效'});
 });
}
