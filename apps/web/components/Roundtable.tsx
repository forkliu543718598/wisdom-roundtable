'use client';
import {useEffect,useState} from 'react';
import {Activity,Check,ChevronRight,Clock3,Download,History,MessagesSquare,Plus,Radio,Trash2,Users} from 'lucide-react';
type Probe={id:string;first_ms:number;total_ms:number;created:number;actual:string};
type Seat={key:string;provider:string;model:string;probe?:Probe;loading?:boolean;error?:string;selected?:boolean};
type Member={provider:string;model:string;seat:string;state:string;phase:number;started:number;elapsed:number;reason:string;first_ms:number;timeout:number};
type Entry={id:string;topic:string;created:number;status:string;deadline:number;note:string;error:string;finish:number;seats:number};
type Turn={phase:number;body:string;seat:string;created:number};
const defaults:Record<string,string>={Codex:'本机 App Server',Cursor:'本机 Agent SDK',Gemini:'Google AI API',DeepSeek:'官方 API'};
const phases=['独立作答','交叉质疑','候选答案','回应与评分','会议纪要'];
const status:Record<string,string>={running:'讨论中',paused:'已暂停',done:'已结束',cancelled:'已取消'};
const initial=['gpt-6.1-sol','auto','',''];
const duration=(v:number)=>v<1000?v+' ms':(v/1000).toFixed(1)+' 秒';
const time=(v:number)=>new Date(v).toLocaleTimeString('zh-CN',{hour12:false});
async function request(path='',body?:unknown){
 const res=await fetch('/api/roundtable'+path,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const data=await res.json();if(!res.ok)throw Error(data.message||'圆桌暂不可用');return data
}
export default function Roundtable(){
 const [data,set]=useState<{list:Entry[];room?:Entry;turns:Turn[];members:Member[]}>({list:[],turns:[],members:[]});
 const [adding,A]=useState(false),[name,Name]=useState(''),[endpoint,Endpoint]=useState(''),[keyEnv,Key]=useState(''),[plugin,Plugin]=useState(''),[plugins,Plugins]=useState<string[]>([]);
 async function addAgent(){
  B(true);E('');
  try{
   const agent=await request('/agents',plugin?{id:name,plugin}:{id:name,url:endpoint,keyEnv});
   C(old=>({...old,[agent.id]:agent.channel}));
   U(old=>old.length<12?[...old,{key:crypto.randomUUID(),provider:agent.id,model:''}]:old);
   A(false);Name('');Endpoint('');Key('');Plugin('');
  }catch(e){E(String(e))}finally{B(false)}
 }
 const [channels,C]=useState(defaults);
 const [seats,U]=useState<Seat[]>(Object.keys(channels).map((provider,i)=>({provider,key:String(i),model:initial[i]})));
 const [models,L]=useState<Record<string,string[]>>({}),[errors,F]=useState<Record<string,string>>({});
 const [topic,T]=useState(''),[note,N]=useState(''),[timeout,W]=useState(60),[minutes,D]=useState(20),[id,I]=useState(''),[busy,B]=useState(false),[error,E]=useState(''),[tick,R]=useState(0),[now,H]=useState(0),[view,V]=useState('prepare');
 const refresh=()=>R(v=>v+1);
 useEffect(()=>{
  let live=true;
  request('/agents').then(({agents,plugins})=>{
   if(!live)return;
   const incoming:Record<string,string>={...defaults};
   for(const a of agents)incoming[a.id]=a.channel;
   C(incoming);Plugins(plugins||[])
  }).catch(e=>{if(live)E(String(e))});
  return()=>{live=false}
 },[]);
 useEffect(()=>{
  let live=true;
  for(const p of Object.keys(channels))request('/models/'+encodeURIComponent(p)).then(({models})=>{
   if(!live)return;
   L(old=>({...old,[p]:models}));U(old=>old.map(s=>s.provider===p&&!s.model?{...s,model:models[0]||''}:s))
  }).catch(e=>{if(live)F(old=>({...old,[p]:e.message}))});
  return()=>{live=false}
 },[channels]);
 useEffect(()=>{
  let live=true;let timer:ReturnType<typeof setTimeout>;
  async function load(){
   try{const result=await request('?id='+encodeURIComponent(id));if(live){set(result);if(!id&&result.room?.status==='running'){I(result.room.id);V('room')}}}
   catch(e){if(live)E(String(e))}
   if(live)timer=setTimeout(load,2000)
  }
  void load();const clock=setInterval(()=>H(Date.now()),1000);H(Date.now());
  return()=>{live=false;clearTimeout(timer);clearInterval(clock)}
 },[id,tick]);
 const {room:r,turns,list,members}=data;
 const active=list.find(x=>x.status==='running');
 function change(s:Seat,values:Partial<Seat>){U(old=>old.map(x=>x.key===s.key?{...x,...values}:x))}
 async function test(s:Seat){
  change(s,{loading:true,probe:undefined,error:'',selected:false});
  try{const probe=await request('/probe',{provider:s.provider,model:s.model});change(s,{probe,loading:false})}
  catch(e){change(s,{loading:false,error:String(e).replace(/^Error: /,'')})}
 }
 const valid=(s:Seat)=>!!s.probe&&now-s.probe.created<1800000;
 const chosen=seats.filter(s=>valid(s)&&s.selected);
 const testing=seats.some(s=>s.loading);
 async function submit(action?:string){
  E('');B(true);
  try{
   const v=await request('',action?{action,note,id:r?.id}:{topic,minutes,timeout,probes:chosen.map(s=>s.probe?.id)});
   I(v.id);V('room');refresh();N('');if(!action){set(old=>({...old,room:undefined}));T('');U(old=>old.map(s=>({...s,selected:false})))}
  }catch(e){E(String(e))}finally{B(false)}
 }
 const end=turns.find(t=>t.phase===4);
 const phase=end?4:Math.max(0,...members.map(m=>m.phase),...turns.map(t=>t.phase));
 const running=r?.status==='running';
 return <div className="round">
 <div className="rtbar"><div className="rttabs"><button aria-pressed={view==='prepare'} onClick={()=>V('prepare')}><Plus/>发起圆桌</button><button aria-pressed={view==='room'} onClick={()=>{I(active?.id||list[0]?.id||'');V('room')}}><History/>{active?'正在讨论':'会议记录'} · {list.length}</button></div>
 <a href="/roundtable-flow.svg" target="_blank">讨论流程 ↗</a><a href="/roundtable-example.png" target="_blank">操作 Demo ↗</a></div>
 {error&&<p role="alert" className="rterr">{error}</p>}
 {view==='prepare'?<>
 <section className="panel"><header><MessagesSquare/><h2>讨论议题</h2><small className="push">{topic.length} / 2000</small></header>
 <textarea placeholder="提出一个问题，例如：怎样让第一次到访的用户愿意留下来？" aria-label="讨论议题" value={topic} onChange={e=>T(e.target.value)} maxLength={2000}/>
 <footer><Clock3/> 会议时限<select aria-label="会议时限" value={minutes} onChange={e=>D(+e.target.value)}>{[5,10,20,30,60].map(n=><option key={n} value={n}>{n} 分钟</option>)}</select>单席限时<select aria-label="单席限时" value={timeout} onChange={e=>W(+e.target.value)}>{[20,30,60,90,120].map(n=><option key={n} value={n}>{n} 秒</option>)}</select><small>单次发言超时自动离席，其他席位继续。</small></footer></section>
 <section className="panel"><header><Users/><h2>参会席位</h2><small>2–12 席</small>
 <button className="button secondary push" disabled={seats.length>=12} onClick={()=>U([...seats,{provider:'Codex',model:initial[0],key:crypto.randomUUID()}])}><Plus/>添加席位</button>
 <button className="button secondary" onClick={()=>A(v=>!v)} aria-expanded={adding}><Plus/>添加 AI</button>
 <button className="button primary" disabled={testing||!seats.some(s=>s.model)} onClick={()=>seats.filter(s=>s.model).forEach(test)}><Activity/>{testing?'正在测试':'全部测延迟'}</button></header>
 <div className="rtguide">选择平台和模型，实测一次 OK 回执，再勾选参会。测试不发送议题，会消耗少量额度，结果 30 分钟有效。</div>
 {adding&&<form className="rtadd" onSubmit={e=>{e.preventDefault();void addAgent()}}>
 <label>显示名称<input required maxLength={40} value={name} onChange={e=>Name(e.target.value)} placeholder="例如 WorkBuddy 或公司助手"/></label>
 <label>接入方式<select value={plugin} onChange={e=>Plugin(e.target.value)}><option value="">兼容 API</option>{plugins.map(p=><option key={p} value={p}>本机插件 · {p}</option>)}</select></label>
 {!plugin&&<><label>API 根地址<input required type="url" value={endpoint} onChange={e=>Endpoint(e.target.value)} placeholder="http://127.0.0.1:11434/v1"/></label><label>密钥环境变量名（可选）<input value={keyEnv} onChange={e=>Key(e.target.value)} placeholder="TEAM_AI_KEY"/></label></>}
 <small>仅有 CLI 的 Agent（如 WorkBuddy）需要先安装对应的本机插件，或提供兼容 API。</small>
 <button className="button primary" disabled={busy}>保存 AI</button>
 </form>}
 <details className="rthelp"><summary>接入我的 Agent · 已注册 {Object.keys(channels).length} 个平台</summary><article>点击添加 AI，可注册兼容接口或选择已安装的本机插件。密钥请放入服务端环境变量。<pre>{JSON.stringify([{id:"我的助手",url:"http://127.0.0.1:11434/v1"}],null,2)}</pre></article></details>
 <div className="rtrow rtlabels"><span>参会</span><span>平台 / 接入方式</span><span>模型</span><span>首响 / 总耗时</span><span>操作</span></div>
 {seats.map(s=><div key={s.key} className={'rtrow '+(valid(s)&&s.selected?'selected':'')}>
 <input type="checkbox" aria-label={s.provider+' 参会'} disabled={!valid(s)} checked={valid(s)&&!!s.selected} onChange={e=>change(s,{selected:e.target.checked})}/>
 <div><select aria-label="平台" value={s.provider} disabled={s.loading} onChange={e=>{const p=e.target.value;change(s,{provider:p,model:initial[Object.keys(channels).indexOf(p)]||models[p]?.[0]||'',probe:undefined,error:'',selected:false})}}>{Object.keys(channels).map(p=><option key={p}>{p}</option>)}</select><small>{channels[s.provider]}</small></div>
 <div><input aria-label={s.provider+' 模型'} list={'list'+s.key} value={s.model} disabled={s.loading} placeholder={errors[s.provider]?'填写模型 ID':'加载目录或输入 ID'} onChange={e=>change(s,{model:e.target.value,probe:undefined,error:'',selected:false})}/><datalist id={'list'+s.key}>{models[s.provider]?.map(m=><option key={m} value={m}/>)}</datalist>
 {models[s.provider]?.length>0&&<select className="rtpick" aria-label={s.provider+' 选择模型'} value="" disabled={s.loading} onChange={e=>change(s,{model:e.target.value,probe:undefined,error:'',selected:false})}><option value="" disabled>从 {models[s.provider].length} 个模型中选择</option>{models[s.provider].map(m=><option key={m}>{m}</option>)}</select>}</div>
 <div>{s.loading?<b>等待首响…</b>:s.error?<small className="rterr">{s.error}</small>:s.probe?<><b>{valid(s)?duration(s.probe.first_ms):'已过期'}</b><small>总计 {duration(s.probe.total_ms)} · {s.probe.actual}</small></>:<small>{errors[s.provider]||'尚未测试'}</small>}</div>
 <div className="rtops"><button disabled={!s.model||s.loading} onClick={()=>test(s)}>{s.probe||s.error?'重测':'测试'}</button><button aria-label="移除席位" disabled={seats.length<=2||s.loading} onClick={()=>U(seats.filter(x=>x.key!==s.key))}><Trash2/></button></div></div>)}
 <footer><b>已选 {chosen.length} 席</b><small>{chosen.length<2?'至少勾选两席':'首席兼任主持，离席后顺延。仅选中的平台会收到议题。'}</small><button className="button primary push" disabled={busy||testing||!!active||!topic.trim()||chosen.length<2} onClick={()=>submit()}>{active?'已有圆桌进行中':'确认参会并开始'}<ChevronRight/></button></footer></section></>:!r?<section className="panel"><header>暂无会议记录</header></section>:<>
 <section className="panel"><header><Radio/><b>{status[r.status]}</b><select aria-label="会议记录" className="push" value={r.id} onChange={e=>{I(e.target.value);N('')}}>{list.map(x=><option key={x.id} value={x.id}>{new Date(x.created).toLocaleString()} · {x.topic.slice(0,18)}</option>)}</select></header>
 <div className="rttopic"><h2>{r.topic}</h2>{r.note&&<p>补充 {r.note}</p>}
 <div className="rtsteps">{phases.map((p,i)=><span key={i} className={i===phase?'here':i<phase?'past':''}>{turns.some(t=>t.phase===i)&&i<phase?<Check/>:'0'+(i+1)} {p}</span>)}</div>
 <small>{r.seats} 席 · {turns.length} 条记录 {running&&' · 剩余 '+Math.max(0,Math.ceil((r.deadline-now)/1000))+' 秒'}</small></div>
 {running&&<footer>{!r.finish&&phase<3&&<><input placeholder="补充下一阶段的背景" value={note} onChange={e=>N(e.target.value)}/><button className="button secondary" disabled={busy||!note.trim()} onClick={()=>submit('note')}>追加</button></>}<button className="button secondary push" disabled={busy||!!r.finish} onClick={()=>submit('finish')}>{r.finish?'准备总结':'提前总结'}</button><button className="button secondary" disabled={busy} onClick={()=>submit('cancel')}>取消</button></footer>}
 {r.status==='paused'&&<footer>{r.error}<button className="button secondary" onClick={()=>submit('resume')}>继续</button></footer>}</section>
 <div className="rtlive"><aside className="panel"><header><Users/><h2>参会名单</h2></header>{members.length===0&&<footer>旧版会议未记录席位配置</footer>}{members.map(m=><article key={m.seat}><b>{m.seat}　{m.provider}</b><small>{m.model} · 首响 {duration(m.first_ms)}</small>{m.state==='left'?<small className="rterr">{phases[m.phase]} · 已离席<br/>{m.reason}</small>:<small>{running&&m.state==='speaking'?phases[m.phase]+' · '+Math.max(0,Math.floor((now-m.started)/1000))+' / '+m.timeout+' 秒':m.elapsed?'上次回复 '+duration(m.elapsed):'等待发言'}</small>}</article>)}</aside>
 <section className="panel">{end&&<article className="rtanswer"><header><h2>会议纪要</h2><a className="push" download="智慧圆桌纪要.md" href={'data:text/markdown;charset=utf-8,'+encodeURIComponent('# '+r.topic+'\n'+r.note+'\n\n'+end.body)}><Download/> 下载</a></header><p>{end.body}</p></article>}
 {phases.slice(0,4).map((p,i)=>{const group=turns.filter(t=>t.phase===i);return <details key={r.id+i} open={running&&i===phase}><summary>{p}　·　{group.length} 条</summary>{!group.length&&<article>暂无发言</article>}{group.map(t=><article key={t.seat}><b>{t.seat}　{time(t.created)}</b><p>{t.body}</p></article>)}</details>})}</section></div>
 </>}
 </div>
}
