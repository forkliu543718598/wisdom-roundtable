import {profiles,customModels,customReply} from './round-custom.js';
import {CodexAdapter,redact} from '../../codex-adapter/src/index.js';
import {Cursor} from '@cursor/sdk';
import {cursorText} from '../../cursor-adapter/src/index.js';
import {randomUUID} from 'node:crypto';
export const providers=['Codex','Cursor','Gemini','DeepSeek'];
export type Selection={provider:string;model:string};
const google='https://generativelanguage.googleapis.com/v1beta/models';
const deep='https://api.deepseek.com';
function auth(p:string){
 const g=p==='Gemini';
 const k=g?process.env.GEMINI_API_KEY||process.env.GOOGLE_API_KEY:process.env.DEEPSEEK_API_KEY;
 if(!k)throw Error('未配置 '+(g?'GEMINI_API_KEY':'DEEPSEEK_API_KEY')+'，设置用户环境变量后重启 OA');
 const h:Record<string,string>={'Content-Type':'application/json'};
 if(g)h['x-goog-api-key']=k;else h.Authorization='Bearer '+k;
 return h;
}
export async function catalog(provider:string):Promise<string[]>{
 if(!providers.includes(provider)){const r=profiles().find(v=>v.id===provider);if(!r)throw Error('未知 Agent');try{return await customModels(r)}catch{throw Error('目录不可用，请检查 Agent 配置或手动填写模型 ID')}}
 if(provider==='Cursor')return ['auto',...(await Cursor.models.list()).map(m=>m.id).filter(x=>x!=='default')];
 if(provider==='Codex'){
  const a=new CodexAdapter();
  try{await a.connect();return (await a.rpc('model/list',{})).data.map((x:any)=>x.model)}finally{a.close()}
 }
 const g=provider==='Gemini';
 const res=await fetch(g?google+'?pageSize=200':deep+'/models',{headers:auth(provider),redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw Error('模型目录 HTTP '+res.status);
 const data=await res.json();
 return g?data.models.filter((m:any)=>m.supportedGenerationMethods?.includes('generateContent')&&m.name.startsWith('models/gemini-')).map((m:any)=>m.name.slice(7)):data.data.map((m:any)=>m.id);
}
export const cleanError=(e:unknown)=>redact(String(e)).replace(/https?:\/\/\S+/g,'').slice(0,180);
export async function invoke({provider,model}:Selection,prompt:string,parent:AbortSignal,limit:number){
 const start=Date.now(),ctrl=new AbortController(),signal=AbortSignal.any([ctrl.signal,parent]);
 let first_ms=0;
 const first=()=>{if(!first_ms)first_ms=Math.max(1,Date.now()-start)};
 const timer=setTimeout(()=>ctrl.abort(Error('超过 '+Math.ceil(limit/1000)+' 秒未完成回复')),limit);
 let client:CodexAdapter|undefined;
 async function send(){
  signal.throwIfAborted();
  if(!providers.includes(provider)){
   const r=profiles().find(v=>v.id===provider);if(!r)throw Error('Agent 已移除');
   const result=await customReply(r,model,prompt,signal,first).catch(()=>{throw Error('自定义 Agent 未完成回复，请检查服务、模型和凭据')});
   return {thread:'',turn:randomUUID(),actual:result.actual||model,text:result.text};
  }
  if(provider==='Codex'){
   const a=client=new CodexAdapter();a.model=model;
   await a.gate();signal.throwIfAborted();const thread=await a.newThread();signal.throwIfAborted();
   const r=await a.turn(thread,prompt,e=>{if(e.method==='item/agentMessage/delta'&&e.params.delta?.trim())first()},signal,limit);
   return {thread,turn:r.turn_id,actual:r.model,text:r.text};
  }
  if(provider==='Cursor'){
   const r=await cursorText(prompt,signal,undefined,{id:model,first});
   return {thread:r.thread_id,turn:r.turn_id,actual:r.model_actual||r.model_reported||'auto',text:r.text};
  }
  const g=provider==='Gemini';
  const res=await fetch(g?google+'/'+model+':streamGenerateContent?alt=sse':deep+'/chat/completions',{
   method:'POST',headers:auth(provider),signal,redirect:'error',
   body:JSON.stringify(g?{contents:[{parts:[{text:prompt}]}]}:{model,messages:[{role:'user',content:prompt}],stream:true})});
  if(!res.ok||!res.body)throw Error(provider+' HTTP '+res.status);
  let raw='',text='',actual=model,turn:string=randomUUID(),complete=false;
  const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
  for(;;){
   const block=await reader.read();raw+=(block.value||'')+(block.done?'\n':'');
   const lines=raw.split('\n');raw=lines.pop()!;
   for(const line of lines){
    if(!line.startsWith('data:')||line.includes('[DONE]'))continue;
    const d=JSON.parse(line.slice(5));
    const c=g?d.candidates?.[0]:d.choices?.[0];
    const delta=g?c?.content?.parts?.filter((p:any)=>!p.thought).map((p:any)=>p.text).join(''):c?.delta?.content;
    if(delta){if(delta.trim())first();text+=delta}
    if(c?.finishReason==='STOP'||c?.finish_reason==='stop')complete=true;
    actual=d.modelVersion||d.model||actual;turn=d.responseId||d.id||turn;
   }
   if(block.done)break;
  }
  if(!complete)throw Error('未收到完整回复');
  return {thread:'',turn,actual,text};
 }
 try{
  const r=await Promise.race([send(),new Promise<never>((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))]);
  if(!r.text.trim())throw Error('空回复');
  first();return {...r,first_ms,total_ms:Date.now()-start};
 }finally{clearTimeout(timer);client?.close()}
}
