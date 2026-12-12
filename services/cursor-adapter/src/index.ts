import {Agent,Cursor,type AgentOptions} from '@cursor/sdk';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {freemem,totalmem,uptime,platform,release,arch} from 'node:os';
import {statfs} from 'node:fs/promises';

export async function sdkAuthStatus(){const auth=await Cursor.auth.status();return {authenticated:auth.status==='logged-in'};}
export function safeAgentOptions(cwd:string):AgentOptions{return {model:{id:'auto'},tools:[],disallowedTools:['shell','mcp','task'],mcpServers:{},local:{cwd,settingSources:[],customTools:{}}};}
export interface CursorResult{text:string;thread_id:string;turn_id:string;model_actual:string|null;model_reported:string|null;tools:string[];tools_reported:string[]|null;}
export async function cursorText(prompt:string,signal:AbortSignal,onEvent?:(e:{type:string;agent_id:string;run_id:string;tools?:string[]})=>void,selection?:{id:string;first:()=>void}):Promise<CursorResult>{
 if(!(await sdkAuthStatus()).authenticated)throw Error('Cursor SDK 尚未登录；CLI 登录与 SDK 登录分别验证');
 const cwd=resolve('data/cursor');await mkdir(cwd,{recursive:true});
 const options=safeAgentOptions(cwd);if(selection)options.model={id:selection.id};const agent=await Agent.create(options);let run:Awaited<ReturnType<typeof agent.send>>|undefined;
 const abort=()=>{if(run?.supports('cancel'))void run.cancel().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
 try{
  if(signal.aborted)throw Error('任务已取消');run=await agent.send(prompt);if(signal.aborted)await run.cancel();let tools:string[]|undefined;
  for await(const e of run.stream()){
   if(e.type==='assistant'&&e.message.content.some(b=>b.type==='text'&&b.text.trim()))selection?.first();
   if(e.type==='system'){tools=e.tools;if(!Array.isArray(tools)||tools.length)throw Error('Cursor 未确认空工具列表，执行准入拒绝');}
   if(e.type==='tool_call'||(e.type==='assistant'&&e.message.content.some(b=>b.type==='tool_use')))throw Error('Cursor 违反无工具策略，拒绝执行');
   if(['system','status','request'].includes(e.type))onEvent?.({type:e.type,agent_id:e.agent_id,run_id:e.run_id,...(e.type==='system'?{tools:e.tools}:{})});
  }
  const result=await run.wait();if(signal.aborted)throw Error('任务已取消或超时');if(result.status!=='finished')throw Error(result.error?.message||`Cursor 返回 ${result.status}`);if(tools?.length)throw Error('工具列表违反准入策略');
  const reported=result.model?.id??null;
  return {text:result.result??'',thread_id:agent.agentId,turn_id:result.id,model_actual:reported&&!['auto','default'].includes(reported)?reported:null,model_reported:reported,tools:[],tools_reported:tools??null};
 }catch(e){if(run?.status==='running')await run.cancel().catch(()=>{});throw e;}finally{signal.removeEventListener('abort',abort);await agent[Symbol.asyncDispose]();}
}
