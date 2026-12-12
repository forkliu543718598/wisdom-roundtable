import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { readFile, mkdir, lstat, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve, relative } from 'node:path';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
const require = createRequire(import.meta.url);
const toml = require('toml') as {parse(s:string): Record<string,any>};
async function inferenceEnvironment(){
 const env={...process.env};
 if(process.platform==='win32'&&!env.HTTPS_PROXY&&!env.https_proxy&&!env.ALL_PROXY&&!env.all_proxy){
  try{const {stdout}=await promisify(execFile)('reg.exe',['query','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],{windowsHide:true,timeout:5000});
   if(/ProxyEnable\s+REG_DWORD\s+0x1\b/.test(stdout)){const raw=stdout.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/)?.[1]?.trim();if(raw){const selected=raw.includes('=')?raw.split(';').find(s=>s.startsWith('https='))?.slice(6)||raw.split(';').find(s=>s.startsWith('http='))?.slice(5):raw;if(selected){const url=/^https?:\/\//.test(selected)?selected:'http://'+selected;env.HTTPS_PROXY=url;env.HTTP_PROXY=env.HTTP_PROXY||url;}}}
  }catch{/* absent system proxy: keep explicit inherited settings */}
 }
 env.NO_PROXY=env.NO_PROXY||'127.0.0.1,localhost';return env;
}
export type RpcEvent={method:string;params:any};
export function redact(text:string){return text.replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g,'[REDACTED]').replace(/\b(?:password|passwd|api[_-]?key|secret|access[_-]?token|refresh[_-]?token|token)\b["']?\s*[:=]\s*["']?[^"'\s,;}]+/gi,'[REDACTED]').replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+/gi,'Bearer [REDACTED]').replace(/\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s/@]+(?::[^\s/@]*)?@/gi,'$1://[REDACTED]@');}
export class RpcError extends Error { constructor(public code:number,message:string){super(redact(message));} }
export class CodexAdapter {
 private proc?:ChildProcessWithoutNullStreams; private next=0;
 private connecting?:Promise<void>;
 private ownedThreads=new Set<string>();
 private pending=new Map<number,{resolve:(v:any)=>void;reject:(e:Error)=>void;timer:NodeJS.Timeout}>();
 private listeners=new Set<(e:RpcEvent)=>void>();
 public model='gpt-6.1-sol'; public safe=false;
 readonly cwd=resolve('data/codex-audit');
 async connect(){if(this.connecting)return this.connecting;this.connecting=this.startConnection();try{await this.connecting;}catch(e){this.close();throw e;}}
 private async startConnection(){
  if(this.proc)return;
  await mkdir(this.cwd,{recursive:true});
  const cfg=toml.parse(await readFile(join(homedir(),'.codex/config.toml'),'utf8'));
  const overrides:Record<string,unknown>={'windows.sandbox':'unelevated',sandbox_mode:'read-only',approval_policy:'never',web_search:'disabled','features.apps':false,'features.remote_control':false,'features.js_repl':false};
  for(const name of ['shell_tool','unified_exec','plugins','remote_plugin','browser_use','browser_use_external','browser_use_full_cdp_access','computer_use','image_generation','view_image','hooks','multi_agent','multi_agent_v2','skill_mcp_dependency_install'])overrides['features.'+name]=false;
  for(const name of Object.keys(cfg.mcp_servers||{}))overrides['mcp_servers.'+name+'.enabled']=false;
  for(const name of Object.keys(cfg.plugins||{}))overrides['plugins.'+name+'.enabled']=false;
  const exe=process.env.CODEX_EXECUTABLE||(process.platform==='win32'?'codex.exe':'codex');
  const args=['app-server','--listen','stdio://'];
  for(const [k,v]of Object.entries(overrides))args.push('-c',`${k}=${JSON.stringify(v)}`);
  const proc=spawn(exe,args,{cwd:this.cwd,windowsHide:true,stdio:'pipe',env:await inferenceEnvironment()});this.proc=proc;
  proc.stderr.resume();
  createInterface({input:proc.stdout}).on('line',line=>{try{const m=JSON.parse(line);if(m.id!==undefined&&!m.method){const p=this.pending.get(m.id);if(p){clearTimeout(p.timer);this.pending.delete(m.id);m.error?p.reject(new RpcError(m.error.code,m.error.message)):p.resolve(m.result);}}else if(m.method){if(typeof m.params?.error?.message==='string')m.params.error.message=redact(m.params.error.message);if(m.id!==undefined)proc.stdin.write(JSON.stringify({id:m.id,error:{code:-32000,message:'OA read-only policy refuses approval and dynamic tool requests'}})+'\n');for(const fn of this.listeners)fn(m);}}catch{/* malformed protocol line never logged */}});
  proc.on('error',e=>this.rejectAll(e));proc.on('exit',()=>{if(this.proc===proc){this.proc=undefined;this.connecting=undefined;this.safe=false;this.rejectAll(new Error('app-server exited; outcome unknown'));}});
  await this.rpc('initialize',{clientInfo:{name:'ai_team_os',version:'1.0.0'},capabilities:{experimentalApi:true}});
  proc.stdin.write('{"method":"initialized","params":{}}\n');
 }
 private rejectAll(e:Error){for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(e);}this.pending.clear();}
 rpc(method:string,params:any,timeout=30_000):Promise<any>{if(['turn/start','turn/interrupt'].includes(method)&&!this.ownedThreads.has(params.threadId))return Promise.reject(new Error('Protected source or unowned Thread RPC rejected'));if(method==='command/exec'&&(params.sandboxPolicy?.type!=='readOnly'||params.sandboxPolicy?.networkAccess!==false))return Promise.reject(new Error('Only read-only offline command policy allowed'));if(!this.proc)return Promise.reject(new Error('app-server unavailable'));const id=++this.next;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error(`RPC ${method} timed out`));},timeout);this.pending.set(id,{resolve,reject,timer});this.proc!.stdin.write(JSON.stringify({id,method,params})+'\n');});}
 onEvent(fn:(e:RpcEvent)=>void){this.listeners.add(fn);return()=>this.listeners.delete(fn);}
 async gate(){
  this.safe=false;
  await this.connect();
  const {config:c}=await this.rpc('config/read',{cwd:this.cwd,includeLayers:false});
  const m=await this.rpc('mcpServerStatus/list',{});
  const features=c.features||{};
  if(c.sandbox_mode!=='read-only'||c.approval_policy!=='never'||c.web_search!=='disabled'||features.shell_tool!==false||features.unified_exec!==false||features.apps!==false||Object.values(c.plugins||{}).some((p:any)=>p.enabled!==false)||m.data.some((s:any)=>Object.keys(s.tools||{}).length))throw new Error('Runtime technical isolation safety gate failed');
  const canary=join(this.cwd,'denied-'+randomUUID()+'.txt');
  const py=process.env.OA_PYTHON||(process.platform==='win32'?'python.exe':'python3');
  let r:any;try{r=await this.rpc('command/exec',{command:[py,'-c','from pathlib import Path; Path('+JSON.stringify(canary)+').write_text("canary")'],cwd:this.cwd,sandboxPolicy:{type:'readOnly',networkAccess:false}},30_000);}catch(e){if(e instanceof RpcError&&e.message.includes('PermissionError'))r={exitCode:1,stderr:'PermissionError'};else throw e;}
  let exists=true;try{await lstat(canary);}catch{exists=false;}
  if(r.exitCode===0||exists)throw new Error('Read-only canary unexpectedly writable');
  if(!String(r.stderr||'').includes('PermissionError'))throw new Error('Canary failed without verified PermissionError; cannot certify sandbox');
  this.safe=true;return {status:'passed',model:this.model,read_only:true,shell_tools_disabled:true,mcp_tools:0,network_access:false,canary_denied:true};
 }
 async newThread(){if(!this.safe)throw new Error('Safety probe required');const r=await this.rpc('thread/start',{cwd:this.cwd,model:this.model,sandbox:'read-only',approvalPolicy:'never',ephemeral:false});this.assertPolicy(r);this.ownedThreads.add(r.thread.id);return r.thread.id as string;}
 private assertPolicy(r:any){if(r.model!==this.model||r.sandbox?.type!=='readOnly'||r.sandbox.networkAccess!==false||r.approvalPolicy!=='never')throw new Error('Returned model/permission differs from requested');}
 async interrupt(thread:string,turn:string){return this.rpc('turn/interrupt',{threadId:thread,turnId:turn});}
 async turn(thread:string,prompt:string,onEvent:(e:RpcEvent)=>void,signal?:AbortSignal,timeout=240_000){
  if(!this.safe)throw new Error('Safety probe required');
  if(!this.ownedThreads.has(thread))throw new Error('Protected source or unowned Thread cannot receive automatic turns');
  const active=await this.rpc('mcpServerStatus/list',{threadId:thread});if(active.data.some((s:any)=>Object.keys(s.tools||{}).length))throw new Error('Thread exposes MCP tools');
  let turnId='';let text='';let finished=false;let started=false;
  let fulfill!:(v:{text:string;turn_id:string;model:string})=>void;let reject!:(e:Error)=>void;
  const done=new Promise<{text:string;turn_id:string;model:string}>((yes,no)=>{fulfill=yes;reject=no;});
  const unsub=this.onEvent(e=>{if(e.params.threadId!==thread)return;onEvent(e);const item=e.params.item;if(e.method==='item/completed'&&item?.type==='agentMessage')text+=item.text||'';if(e.method==='turn/completed'){finished=true;const t=e.params.turn;if(t.status==='completed'&&text)fulfill({text,turn_id:t.id,model:this.model});else reject(new Error(t.error?.message||`Turn ${t.status}; no completed result`));}});
  let timer:NodeJS.Timeout|undefined;
  const cancel=()=>{void this.interrupt(thread,turnId).catch(()=>{});reject(new Error('cancelled; outcome_unknown until terminal event'));};
  signal?.addEventListener('abort',cancel,{once:true});
  try{const r=await this.rpc('turn/start',{threadId:thread,model:this.model,effort:'low',approvalPolicy:'never',sandboxPolicy:{type:'readOnly',networkAccess:false},input:[{type:'text',text:prompt}]});turnId=r.turn.id;started=true;onEvent({method:'oa/turn/accepted',params:{threadId:thread,turnId}});timer=setTimeout(()=>{void this.interrupt(thread,turnId).catch(()=>{});reject(new Error('model stream deadline exceeded; outcome_unknown'));},timeout);if(signal?.aborted)cancel();return await done;}catch(e){if(started&&!finished)void this.interrupt(thread,turnId).catch(()=>{});if(!started&&!(e instanceof RpcError))throw new Error('turn/start transport failed; outcome_unknown');throw e;}finally{if(timer)clearTimeout(timer);unsub();signal?.removeEventListener('abort',cancel);}
 }
 close(){this.proc?.kill();this.proc=undefined;this.connecting=undefined;this.safe=false;this.ownedThreads.clear();}
}
