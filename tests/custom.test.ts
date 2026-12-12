import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import Fastify from 'fastify';
import {openStore} from '../packages/database/src/index.js';
import {registerRoundtables} from '../services/api/src/roundtable.js';
import {runPanel} from '../services/orchestrator/src/roundtable.js';
test('local compatible server and plugin: discovery, probe, confirmation, debate, minutes',async()=>{
 const base=process.cwd(),tmp=mkdtempSync(join(tmpdir(),'roundtable-test-'));
 const server=createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  const payload=JSON.parse(raw||'{}');
  const text=raw.includes('连接检查')?'OK':'测试发言。评分：8/10';
  if(req.url==='/v1/chat/completions'){
   res.setHeader('content-type','text/event-stream');
   res.end('data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');return;
  }
  res.end(JSON.stringify({models:['alpha'],data:[{id:'org/beta'}],text,model:payload.model}));
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const addr=server.address() as {port:number};
 const origin='http://127.0.0.1:'+addr.port;
 process.env.AGENT_URL=origin;
 const db=openStore(':memory:'),api=Fastify();
 try{
 process.chdir(tmp);mkdirSync('config');mkdirSync('plugins');
 copyFileSync(join(base,'plugins/example.mjs'),'plugins/example.mjs');
 writeFileSync('config/roundtable.local.json',JSON.stringify([{id:'My API',url:origin+'/v1'},{id:'Plugin',plugin:'example.mjs'}]));
 registerRoundtables(api,db);
 const root='/api/roundtable';
 const added=await api.inject({method:'POST',url:root+'/agents',payload:{id:'Added in UI',url:origin+'/v1'}});
 assert.equal(added.statusCode,201);
 assert.ok((await api.inject({url:root+'/agents'})).json().agents.some((x:{id:string})=>x.id==='Added in UI'));
 const probes:string[]=[];
 for(const provider of ['Added in UI','Plugin']){
  const m=await api.inject({url:root+'/models/'+encodeURIComponent(provider)});
  const model=m.json().models[0];assert.ok(model);
  const p=await api.inject({method:'POST',url:root+'/probe',payload:{provider,model}});
  assert.equal(p.statusCode,200);probes.push(p.json().id);
 }
 const payload={topic:'独立测试',probes};
 const room=await api.inject({method:'POST',url:root,payload});
 assert.equal(room.statusCode,200);
 await runPanel(db,room.json().id,new AbortController().signal);
 const report=(await api.inject({url:root})).json();
 assert.equal(report.turns.length,8);assert.equal(report.room.status,'done');
 assert.match(report.turns[7].body,/强共识/);
 }finally{process.chdir(base);db.close();server.close();await api.close()}
});
