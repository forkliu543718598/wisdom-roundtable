import {readFileSync,writeFileSync,mkdirSync,renameSync,readdirSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
export type AgentConfig={id:string;url?:string;keyEnv?:string;models?:string[];plugin?:string};
export type AgentPlugin={
 models:(signal:AbortSignal)=>Promise<string[]>;
 reply:(p:{model:string;prompt:string;signal:AbortSignal;first:()=>void})=>Promise<{text:string;actual?:string}>;
};
export function profiles():AgentConfig[]{
 let data:string;
 try{data=readFileSync(resolve('config/roundtable.local.json'),'utf8').replace(/^\uFEFF/,'')}
 catch(e:any){if(e.code==='ENOENT')return [];throw e}
 return validate(JSON.parse(data));
}
function validate(rows:AgentConfig[]){
 if(!Array.isArray(rows)||rows.length>40)throw Error('Agent 配置应为数组，最多 40 项');
 const ids=new Set(['Codex','Cursor','Gemini','DeepSeek','__proto__','prototype','constructor']);
 for(const r of rows){
  if(typeof r?.id!=='string'||! /^[\p{L}\p{N}_ -]{1,40}$/u.test(r.id)||ids.has(r.id)||r.id in Object.prototype)throw Error('Agent 名称无效或重复');
  ids.add(r.id);
  if(r.plugin){
   if(!/^[a-zA-Z0-9_-]+\.mjs$/.test(r.plugin))throw Error('插件必须是 plugins 目录下的 mjs 文件');
  }else{
   if(typeof r.url!=='string')throw Error('请填写 API 根地址');
   const u=new URL(r.url);
   if(u.username||u.password||u.search||u.hash||!(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('只允许 HTTPS 或本机 HTTP 服务');
   if(r.keyEnv&&!/^[A-Z][A-Z0-9_]*$/.test(r.keyEnv))throw Error('密钥字段应填写环境变量名');
  }
 }
 return rows;
}
export function availablePlugins(){
 const dir=resolve('plugins');
 return existsSync(dir)?readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile()&&/^[a-zA-Z0-9_-]+\.mjs$/.test(e.name)).map(e=>e.name):[];
}
export function addProfile(value:AgentConfig){
 if(value.plugin&&!availablePlugins().includes(value.plugin))throw Error('请选择已安装的插件');
 const rows=validate([...profiles(),value]);
 mkdirSync('config',{recursive:true});
 const path=resolve('config/roundtable.local.json');
 writeFileSync(path+'.tmp',JSON.stringify(rows,null,2),{mode:0o600});
 renameSync(path+'.tmp',path);
 return {id:value.id,channel:value.plugin?'本机插件':'兼容 API'};
}
async function plugin(r:AgentConfig):Promise<AgentPlugin>{return import(pathToFileURL(resolve('plugins',r.plugin!)).href)}
async function request(r:AgentConfig,path:string,signal:AbortSignal,body?:unknown){
 const headers:Record<string,string>={'Content-Type':'application/json'};
 if(r.keyEnv){
  const key=process.env[r.keyEnv];if(!key)throw Error('未配置 '+r.keyEnv);
  headers.Authorization='Bearer '+key;
 }
 const res=await fetch(r.url!.replace(/\/$/,'')+path,{signal,headers,redirect:'error',...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 if(!res.ok)throw Error('Agent HTTP '+res.status);
 return res;
}
export async function customModels(r:AgentConfig){
 const signal=AbortSignal.timeout(12000);
 try{
  const rows=r.plugin?await (await plugin(r)).models(signal):(await (await request(r,'/models',signal)).json()).data.map((x:any)=>x.id);
  if(!Array.isArray(rows)||!rows.length)throw Error('目录为空，请手动填写模型 ID');
  return rows.filter(x=>typeof x==='string').slice(0,500);
 }catch(e){if(r.models?.length)return r.models;throw e}
}
export async function customReply(r:AgentConfig,model:string,prompt:string,signal:AbortSignal,first:()=>void){
 if(r.plugin)return (await plugin(r)).reply({model,prompt,signal,first});
 const res=await request(r,'/chat/completions',signal,{model,messages:[{role:'user',content:prompt}],stream:true});
 if(res.headers.get('content-type')?.includes('application/json')){
  const d=await res.json();return {text:d.choices[0].message.content,actual:d.model};
 }
 const reader=res.body!.pipeThrough(new TextDecoderStream()).getReader();
 let raw='',text='',actual=model,done=false;
 for(;;){
  const b=await reader.read();raw+=(b.value||'')+(b.done?'\n':'');
  const lines=raw.split('\n');raw=lines.pop()!;
  for(const l of lines){
   if(!l.startsWith('data:'))continue;
   const payload=l.slice(5).trim();if(!payload)continue;
   if(payload==='[DONE]'){done=true;continue}
   const data=JSON.parse(payload),c=data.choices?.[0],delta=c?.delta?.content;
   if(delta){if(delta.trim())first();text+=delta}
   if(c?.finish_reason==='stop')done=true;
   actual=data.model||actual;
  }
  if(b.done)break;
 }
 if(!done)throw Error('回复中断');
 return {text,actual};
}
