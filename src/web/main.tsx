import {useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {api,uploadAsset} from './api.ts';
import {AccountSettings} from './AccountSettings.tsx';
import type {Account,ModelCheck} from './AccountSettings.tsx';
import {MediaPanel} from './MediaPanel.tsx';
import type {AssetReview} from './MediaPanel.tsx';
import type {Asset} from './media.ts';
import './styles.css';
import {directModels} from '../domain/omni.ts';
import {ChatResult,ChatRequestState} from './ChatResult.tsx';
import {JobPanel} from './JobPanel.tsx';
import type {Job,JobDetail,JobAction} from './JobPanel.tsx';
type Project={id:string;name:string;archived_at:string|null;version:number};
type Chat={id:string;title:string;archived_at:string|null;version:number};
type Settings={operation?:'text'|'image'|'video';aspectRatio?:'1:1'|'9:16'|'16:9';durationSeconds?:number;resolution?:string;modelLabel?:string;referenceAssetIds?:string[]};
type Draft={text:string;settings_json:string;version:number};
type Message={id:string;sequence:number;role:string;content:string;source:string;job_id:string|null;account_id:string|null;media_asset_id:string|null};
type Thread={messages:Message[];draft:Draft;hasOlder:boolean};
type Continuity={content:string;omitted:number;throughSequence:number;draftVersion:number;referenceCount:number};
type Instructions={content:string;version:number};

function canonicalSettings(value:Settings){return JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))));}

function App(){
 const [projects,setProjects]=useState<Project[]>([]),[chats,setChats]=useState<Chat[]>([]),[accounts,setAccounts]=useState<Account[]>([]);
 const [projectId,setProjectId]=useState(''),[chatId,setChatId]=useState(''),[accountId,setAccountId]=useState('');
 const [older,setOlder]=useState<Message[]>([]),[olderMore,setOlderMore]=useState<boolean|null>(null);
 const [continuity,setContinuity]=useState<Continuity|null>(null);
 const [thread,setThread]=useState<Thread|null>(null),[instructions,setInstructions]=useState<Instructions|null>(null);
 const [text,setText]=useState(''),[settings,setSettings]=useState<Settings>({}),[detail,setDetail]=useState<JobDetail|null>(null);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[showArchived,setShowArchived]=useState(false),[view,setView]=useState<'workspace'|'accounts'|'media'|'context'>('workspace');
 const [projectName,setProjectName]=useState(''),[chatName,setChatName]=useState(''),[reply,setReply]=useState('');
 const [search,setSearch]=useState(''),[sidebarOpen,setSidebarOpen]=useState(false);
 const actionLock=useRef(false);
 const [jobs,setJobs]=useState<Job[]>([]);
 const [delivery,setDelivery]=useState<'none'|'api'>('none');
 const [sending,setSending]=useState(false);
 const pollCounts=useRef(new Map<string,number>());
 const [advanced,setAdvanced]=useState(false);
 const endOfThread=useRef<HTMLDivElement>(null);
 const activeRequest=jobs.find(j=>['prepared','blocked_quota','user_submitted','needs_reconciliation'].includes(j.state));
 const [assets,setAssets]=useState<Asset[]>([]);
 const [moreAssets,setMoreAssets]=useState(false);
 const [runtime,setRuntime]=useState<{mode:string;shutdownAvailable:boolean}|null>(null);
 const [shutdownRequested,setShutdownRequested]=useState(false);
 const [apiConfigured,setApiConfigured]=useState(false),[modelChecks,setModelChecks]=useState<ModelCheck[]>([]);
 const [browser,setBrowser]=useState<{available:boolean;browser:string|null}>({available:false,browser:null});
 const requestKey=useRef<{identity:string;key:string}|null>(null);
 const [savedInstructions,setSavedInstructions]=useState('');
 const project=projects.find(x=>x.id===projectId),chat=chats.find(x=>x.id===chatId);
 const locked=!!(project?.archived_at||chat?.archived_at);
 const instructionsDirty=!!instructions&&instructions.content!==savedInstructions;
 const canSend=!!thread&&!locked&&!busy&&!instructionsDirty&&!activeRequest&&!!text.trim()&&delivery==='api'&&apiConfigured;
 const connectionHint=delivery==='api'?'Separate API billing · Google subscription credits are not used.':apiConfigured?'Choose Direct API to send within this chat.':'No generation connection. Saved subscription accounts cannot generate here.';
 const dirty=!!thread&&(thread.draft.text!==text||canonicalSettings(JSON.parse(thread.draft.settings_json))!==canonicalSettings(settings));
 async function action(fn:()=>Promise<void>){if(actionLock.current)return false;actionLock.current=true;setBusy(true);setError('');setNotice('');try{await fn();return true;}catch(e){setError(e instanceof Error?e.message:'Operation failed.');return false;}finally{actionLock.current=false;setBusy(false);}}
 async function refreshProjects(){setProjects(await api<Project[]>('/projects'));}
 async function refreshAccounts(){const items=await api<Account[]>('/accounts');setAccounts(items);setAccountId(old=>items.some(a=>a.id===old&&!a.disabled_at)?old:items.filter(a=>!a.disabled_at).length===1?items.find(a=>!a.disabled_at)!.id:'');}
 async function selectProject(id:string){if(id===projectId)return;if((dirty||instructionsDirty||reply.trim())&&!window.confirm('Discard unsaved changes?'))return;setReply('');setProjectId(id);setChatId('');setThread(null);setText('');setSettings({});setDetail(null);setChats([]);setJobs([]);setAssets([]);setMoreAssets(false);setInstructions(null);requestKey.current=null;const [cs,ins,media]=await Promise.all([api<Chat[]>('/projects/'+id+'/chats'),api<Instructions>('/projects/'+id+'/instructions'),api<Asset[]>('/projects/'+id+'/assets')]);setAssets(media);setMoreAssets(media.length===100);setChats(cs);setInstructions(ins);setSavedInstructions(ins.content);}
 async function selectChat(id:string){if(id===chatId)return;if((dirty||reply.trim())&&!window.confirm('Discard unsaved changes?'))return;setReply('');const [t,nextJobs]=await Promise.all([api<Thread>('/chats/'+id+'/thread'),api<Job[]>('/chats/'+id+'/jobs')]);setChatId(id);setJobs(nextJobs);requestKey.current=null;setThread(t);setText(t.draft.text);setSettings(JSON.parse(t.draft.settings_json));const unfinished=nextJobs.find(j=>['prepared','blocked_quota','user_submitted','needs_reconciliation'].includes(j.state));const latest=unfinished??nextJobs[0];setDetail(latest?await api<JobDetail>('/jobs/'+latest.id):null);setAdvanced(false);}
 async function saveDraft(){if(!thread)throw new Error('Select a chat.');if(!dirty)return thread.draft;const d=await api<Draft>('/chats/'+chatId+'/draft','PUT',{text,settings,version:thread.draft.version});setThread({...thread,draft:d});setSettings(JSON.parse(d.settings_json));return d;}
 async function loadOlder(){
  const before=older[0]?.sequence??thread?.messages[0]?.sequence;if(!before)return;
  const page=await api<{messages:Message[];hasOlder:boolean}>('/chats/'+chatId+'/messages?before='+before);
  setOlder(items=>[...page.messages,...items.filter(m=>!page.messages.some(x=>x.id===m.id))]);setOlderMore(page.hasOlder);
 }
 async function refreshThread(){
  const next=await api<Thread>('/chats/'+chatId+'/thread');
  if(olderMore!==null&&thread){
   const first=next.messages[0]?.sequence,last=thread.messages.at(-1)?.sequence;
   if(first!==undefined&&last!==undefined&&first<=last+1){
    setOlder(items=>Array.from(new Map([...items,...thread.messages].filter(m=>m.sequence<first).map(m=>[m.id,m])).values()).sort((a,b)=>a.sequence-b.sequence));
   }else{setOlder([]);setOlderMore(null);}
  }
  setThread(next);
 }
 async function inspectContinuity(){setContinuity(await api<Continuity>('/chats/'+chatId+'/continuity'));}
 useEffect(()=>{setOlder([]);setOlderMore(null);setContinuity(null);},[chatId]);
 async function refreshJobs(id=chatId){if(!id)return;setJobs(await api<Job[]>('/chats/'+id+'/jobs'));}
 async function refreshAssets(){const page=await api<Asset[]>('/projects/'+projectId+'/assets');setAssets(page);setMoreAssets(page.length===100);}
 async function loadMoreAssets(){const last=assets.at(-1);if(!last)return;const next=await api<Asset[]>('/projects/'+projectId+'/assets?before='+last.id);setAssets(a=>[...a,...next.filter(x=>!a.some(y=>y.id===x.id))]);setMoreAssets(next.length===100);}
 async function importMedia(file:File,jobId?:string,attach=false,confirmedIdentity?:true){
  if(!projectId)throw new Error('Select a project.');
  const asset=await uploadAsset<Asset>(projectId,file,jobId,confirmedIdentity);
  await refreshAssets();
  if(attach&&asset.archived_at)throw new Error('This file already exists as an archived reference. Restore it in Media first.');
  if(attach)setSettings(s=>({...s,referenceAssetIds:[...new Set([...(s.referenceAssetIds??[]),asset.id])].slice(0,8)}));
  if(jobId){setDetail(await api<JobDetail>('/jobs/'+jobId));await refreshJobs();await refreshThread();}
  setNotice('Saved original: '+asset.filename);
 }
 async function attachFiles(files:File[]){
  if(!files.length)return;
  if(files.length>8-(settings.referenceAssetIds??[]).length)throw new Error('Select only the remaining reference slots (maximum 8).');
  // Sequential imports preserve the storage adapter's single-writer contract.
  let saved=0;
  try{for(const file of files){await importMedia(file,undefined,true);saved++;}}
  catch(e){throw new Error(saved+' of '+files.length+' files saved. '+(e instanceof Error?e.message:'Import failed.'));}
  if(files.length>1)setNotice('Saved '+saved+' reference files.');
 }
 async function reviewAsset(id:string,input:AssetReview){
  await api('/projects/'+projectId+'/assets/'+id,'PATCH',input);
  await refreshAssets();
  if(input.archived)setSettings(s=>({...s,referenceAssetIds:(s.referenceAssetIds??[]).filter(x=>x!==id)}));
 }
 function toggleReference(id:string){setSettings(s=>({...s,referenceAssetIds:(s.referenceAssetIds??[]).includes(id)?(s.referenceAssetIds??[]).filter(x=>x!==id):[...(s.referenceAssetIds??[]),id]}));}
 async function prepareJob(direct=false,quiet=false){
  const draft=await saveDraft();
  const identity=JSON.stringify([chatId,direct?'developer-api':accountId,draft.version]);
  if(requestKey.current?.identity!==identity)requestKey.current={identity,key:crypto.randomUUID()};
  const next=await api<JobDetail>('/chats/'+chatId+(direct?'/api-jobs':'/jobs'),'POST',{...(direct?{}:{accountId}),draftVersion:draft.version,idempotencyKey:requestKey.current.key,reuseActive:true});
  requestKey.current=null;setDetail(next);
  await refreshThread();await refreshJobs();
  if(!quiet)setNotice(direct?'API '+next.job.operation+' prepared. Review the saved request before spending.':next.job.state==='blocked_quota'?'Job saved and paused.':'Manual job prepared and saved.');
  return next;
 }
 async function sendMessage(){
  if(!canSend)return;
  setSending(true);setAdvanced(false);
  try{
   const next=await prepareJob(true,true);
   const jid=next.job.id;
   // The persisted user turn is visible before any provider call. Clear only the saved draft
   // corresponding to this turn. A concurrent draft edit is never silently overwritten.
   const saved=await api<Thread>('/chats/'+chatId+'/thread');
   if(saved.draft.version===next.job.draft_version&&saved.draft.text===next.job.prompt){
    const cleared=await api<Draft>('/chats/'+chatId+'/draft','PUT',{text:'',settings:JSON.parse(saved.draft.settings_json),version:saved.draft.version});
    setThread({...saved,draft:cleared});setText('');setSettings(JSON.parse(cleared.settings_json));
   }
   setNotice('');
   if(next.apiRun?.status!=='ready')return;
   const result=await api<JobDetail>('/jobs/'+jid+'/api-execute','POST',{action:'start',acceptBilling:true});
   setDetail(result);await refreshJobs();await refreshAssets();await refreshThread();
  }finally{setSending(false);}
 }
  async function openAccount(id:string){
  await api('/accounts/'+id+'/open','POST',{});
  setNotice('Browser launched. Sign in or verify the Google account in its own window.');
 }
 async function openRequest(copy=true){
  if(!detail)return;
  let copied=false;
  if(copy){try{await navigator.clipboard.writeText(detail.packet.content);copied=true;}catch{/* Manual copy remains available in request details. */}}
  await api('/jobs/'+detail.job.id+'/open-browser','POST',{});
  setNotice(copy?(copied?'Prompt copied and account window launched. Paste it in Google, attach your references and submit yourself.':'Account window launched. Clipboard permission denied; copy the saved prompt manually from request details.'):'Account window launched. Check the original Google request; do not submit again.');
 }
 async function apiExecute(action:'start'|'check'){
  if(!detail)return;
  const next=await api<JobDetail>('/jobs/'+detail.job.id+'/api-execute','POST',action==='start'?{action,acceptBilling:true}:{action});
  setDetail(next);await refreshJobs();await refreshAssets();await refreshThread();
  if(action==='start'||next.apiRun?.status!=='pending')setNotice(next.apiRun?.status==='completed'?'API '+next.job.operation+' saved locally.':'API status: '+next.apiRun?.status);
 }
 async function jobAction(input:JobAction){
  if(!detail)return;
  const next=await api<JobDetail>('/jobs/'+detail.job.id+'/actions','POST',input);
  setDetail(next);await refreshJobs();await refreshThread();
 }
 useEffect(()=>{void action(async()=>{await Promise.all([refreshProjects(),refreshAccounts(),api<{configured:boolean}>('/developer-api').then(x=>setApiConfigured(x.configured)),api<{available:boolean;browser:string|null}>('/browser').then(setBrowser),api<{mode:string;shutdownAvailable:boolean}>('/runtime').then(setRuntime)]);});},[]);
 useEffect(()=>{const run=detail?.apiRun,jid=detail?.job.id;
  if(view!=='workspace'||busy||locked||!jid||!run)return;
  const local=run.status==='dispatching',remote=run.status==='pending'&&!!run.interaction_id&&apiConfigured;
  if(!local&&!remote)return;
  const pollKey=jid+':'+run.status,count=pollCounts.current.get(pollKey)??0;if(count>=20)return;
  const timer=window.setTimeout(()=>{
   if(actionLock.current)return;pollCounts.current.set(pollKey,count+1);
   void action(async()=>{if(remote){await apiExecute('check');return;}const next=await api<JobDetail>('/jobs/'+jid);setDetail(next);await refreshJobs();await refreshAssets();await refreshThread();});
  },5000);
  return()=>window.clearTimeout(timer);
 },[view,busy,locked,apiConfigured,detail]);
 useEffect(()=>{if(view==='workspace'&&(sending||detail?.apiRun?.status==='completed'))endOfThread.current?.scrollIntoView({block:'end'});},[view,sending,thread?.messages.length,detail?.apiRun?.status]);
 useEffect(()=>{const handler=(e:BeforeUnloadEvent)=>{if(dirty||instructionsDirty||reply.trim()){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',handler);return()=>window.removeEventListener('beforeunload',handler);},[dirty,instructionsDirty,reply]);

 async function newChat(){
  const current=project&&!project.archived_at?project:undefined;
  if(current){
   if((dirty||reply.trim())&&!window.confirm('Discard unsaved changes?'))return;
   const c=await api<Chat>('/projects/'+current.id+'/chats','POST',{title:'New chat'});
   setChats(await api<Chat[]>('/projects/'+current.id+'/chats'));
   const t=await api<Thread>('/chats/'+c.id+'/thread');setChatId(c.id);setThread(t);setText(t.draft.text);setSettings(JSON.parse(t.draft.settings_json));setJobs([]);setDetail(null);setReply('');requestKey.current=null;
  }else{
   if((dirty||instructionsDirty||reply.trim())&&!window.confirm('Discard unsaved changes?'))return;
   const p=projects.find(item=>item.name==='Personal workspace'&&!item.archived_at)??await api<Project>('/projects','POST',{name:'Personal workspace'});await refreshProjects();setProjectId(p.id);
   const c=await api<Chat>('/projects/'+p.id+'/chats','POST',{title:'New chat'});
   const [cs,ins,t,media]=await Promise.all([api<Chat[]>('/projects/'+p.id+'/chats'),api<Instructions>('/projects/'+p.id+'/instructions'),api<Thread>('/chats/'+c.id+'/thread'),api<Asset[]>('/projects/'+p.id+'/assets')]);
   setChats(cs);setInstructions(ins);setSavedInstructions(ins.content);setChatId(c.id);setThread(t);setText(t.draft.text);setSettings(JSON.parse(t.draft.settings_json));setAssets(media);setMoreAssets(media.length===100);setJobs([]);setDetail(null);setReply('');requestKey.current=null;
  }
  setView('workspace');setSidebarOpen(false);setAdvanced(false);
 }
 const showChat=()=>{setView('workspace');setSidebarOpen(false);};
 const navTo=(v:typeof view)=>{setView(v);setSidebarOpen(false);};
 return <div className="app-shell">
 <aside className={'sidebar '+(sidebarOpen?'is-open':'')} aria-label="Navigation">
  <div className="brand"><span className="brand-mark" aria-hidden="true">✦</span><div><strong>ShadowBridge</strong><small>Creative workspace</small></div><button className="mobile-close icon-button" aria-label="Close navigation" onClick={()=>setSidebarOpen(false)}>×</button></div>
  <button className="new-chat" disabled={busy||shutdownRequested} onClick={()=>void action(newChat)}><span aria-hidden="true">＋</span> New chat</button>
  <input className="search" aria-label="Search projects" placeholder="Search projects" value={search} onChange={e=>setSearch(e.target.value)}/>
  <div className="sidebar-scroll"><div className="sidebar-label">Projects</div>
  {projects.filter(p=>(showArchived||!p.archived_at)&&p.name.toLowerCase().includes(search.toLowerCase())).map(p=><div key={p.id}><button className={'nav project-nav '+(p.id===projectId?'selected':'')} disabled={busy} onClick={()=>void action(async()=>{await selectProject(p.id);showChat();})}><span aria-hidden="true">▱</span>{p.name}{p.archived_at?' · archived':''}</button>
   {p.id===projectId&&<div className="nested-chats">{chats.filter(c=>showArchived||!c.archived_at).map(c=><button className={'nav chat-nav '+(chatId===c.id?'selected':'')} key={c.id} disabled={busy} onClick={()=>void action(async()=>{await selectChat(c.id);showChat();})}><span aria-hidden="true">◌</span>{c.title}{c.archived_at?' · archived':''}</button>)}<form className="sidebar-form" onSubmit={e=>{e.preventDefault();void action(async()=>{const c=await api<Chat>('/projects/'+p.id+'/chats','POST',{title:chatName});setChatName('');setChats(await api<Chat[]>('/projects/'+p.id+'/chats'));await selectChat(c.id);showChat();});}}><input aria-label="Chat title" placeholder="Chat title" value={chatName} required maxLength={100} onChange={e=>setChatName(e.target.value)}/><button disabled={busy||!!p.archived_at}>Add chat</button></form></div>}</div>)}
  <details className="sidebar-create"><summary>＋ New project</summary><form onSubmit={e=>{e.preventDefault();void action(async()=>{const p=await api<Project>('/projects','POST',{name:projectName});setProjectName('');await refreshProjects();await selectProject(p.id);showChat();});}}><label htmlFor="project-name">New project</label><div className="inline"><input id="project-name" value={projectName} onChange={e=>setProjectName(e.target.value)} required maxLength={100}/><button disabled={busy}>Add</button></div></form></details>
  <label className="check quiet-check"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Show archived</label></div>
  <div className="sidebar-bottom"><button className={'nav '+(view==='workspace'?'selected':'')} disabled={busy} onClick={()=>navTo('workspace')}>◌ <span>Workspace</span></button><button className={'nav '+(view==='accounts'?'selected':'')} disabled={busy} onClick={()=>navTo('accounts')}>⚙ <span>Settings</span></button><small>Private on this device</small></div>
 </aside>
 <main className="main-stage">
  <header className="topbar"><div className="top-title"><button className="mobile-menu icon-button" aria-label="Open navigation" aria-expanded={sidebarOpen} onClick={()=>setSidebarOpen(v=>!v)}>☰</button><div><small>{view==='accounts'?'Preferences':project?.name??'Your workspace'}</small><h2>{view==='accounts'?'Accounts & connections':view==='media'?'Media library':view==='context'?'Project context':chat?.title??project?.name??'ShadowBridge'}</h2></div></div>
  {project&&view!=='accounts'&&<nav className="top-actions" aria-label="Workspace sections"><button disabled={busy} aria-pressed={view==='workspace'} onClick={()=>navTo('workspace')}>Chat</button><button disabled={busy} aria-pressed={view==='media'} onClick={()=>navTo('media')}>Media</button><button disabled={busy} aria-pressed={view==='context'} onClick={()=>navTo('context')}>Context</button></nav>}</header>
  {(error||notice||busy)&&<div className="feedback">{error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="notice">{notice}</p>}{busy&&<p className="muted" role="status">Working…</p>}</div>}
  {shutdownRequested?<div className="welcome"><h1>Workspace shutdown requested</h1><p>Saved data stays on your device. Close this tab and launch ShadowBridge again when needed.</p></div>:view==='accounts'?<AccountSettings accounts={accounts} busy={busy} configured={apiConfigured} shutdownAvailable={!!runtime?.shutdownAvailable} onShutdown={()=>{if((dirty||instructionsDirty||reply.trim())&&!window.confirm('There are unsaved edits. Close the workspace without saving them?'))return;if(!window.confirm('Stop the local workspace? Saved data will stay on this device.'))return;void action(async()=>{await api('/runtime/shutdown','POST',{confirm:true});setShutdownRequested(true);});}} modelChecks={modelChecks} onCheckModels={()=>void action(async()=>{setModelChecks(await api<ModelCheck[]>('/developer-api/check-models','POST',{}));setNotice('Model metadata check completed. Generation entitlement and quota are not verified.');})} browserAvailable={browser.available} onOpen={id=>void action(()=>openAccount(id))} onAdd={(displayName,surface,profileLabel)=>action(async()=>{const added=await api<Account>('/accounts','POST',{displayName,surface,profileLabel});await refreshAccounts();setAccountId(added.id);if(browser.available){try{await openAccount(added.id);}catch(e){setNotice('Account saved. Use Open browser to try again.');setError(e instanceof Error?e.message:'Browser launch failed.');}}else setNotice('Account shortcut saved. Sign in with Google in your browser.');})} onEdit={(id,input)=>void action(async()=>{await api('/accounts/'+id,'PATCH',input);await refreshAccounts();})} onQuota={(id,status)=>void action(async()=>{await api('/accounts/'+id+'/quota-observations','POST',{status});await refreshAccounts();})} onKey={key=>action(async()=>{await api('/developer-api/key','PUT',{key});setApiConfigured(true);setModelChecks([]);setNotice('Key configured for this session. Access is not verified.');})} onDisconnect={()=>void action(async()=>{await api('/developer-api/key','DELETE');setApiConfigured(false);setDelivery('none');setModelChecks([]);setNotice('Developer API disconnected.');})}/>:view==='media'&&project?<div className="content-page"><MediaPanel key={projectId} assets={assets} moreAssets={moreAssets} onMore={()=>void action(loadMoreAssets)} busy={busy} locked={!!project.archived_at} referenceIds={settings.referenceAssetIds??[]} canSelect={!!chat&&!locked} onToggle={toggleReference} onImport={file=>void action(()=>importMedia(file))} onReview={(id,input)=>void action(()=>reviewAsset(id,input))}/></div>:view==='context'&&project?<div className="content-page"><section className="settings-section"><h1>Project context</h1><p className="muted">Instructions apply to every prepared request in this project.</p>{instructions&&<><label htmlFor="instructions">Instructions · v{instructions.version}{instructionsDirty?' · unsaved':''}</label><textarea id="instructions" dir="auto" rows={9} maxLength={8000} disabled={!!project.archived_at} value={instructions.content} onChange={e=>setInstructions({...instructions,content:e.target.value})}/><button className="primary" disabled={busy||!!project.archived_at} onClick={()=>void action(async()=>{const updated=await api<Instructions>('/projects/'+project.id+'/instructions','PUT',{content:instructions.content,version:instructions.version});setInstructions(updated);setSavedInstructions(updated.content);setNotice('Instructions saved.');})}>Save instructions</button></>}</section><section className="settings-section"><h2>Manage project</h2><div className="inline wrap"><button disabled={busy} onClick={()=>void action(async()=>{const name=window.prompt('Project name',project.name);if(name){await api('/projects/'+project.id,'PATCH',{name,version:project.version});await refreshProjects();}})}>Rename project</button><button disabled={busy} onClick={()=>void action(async()=>{if(!project.archived_at&&!window.confirm('Archive project? Unsaved changes are not included.'))return;await api('/projects/'+project.id,'PATCH',{archived:!project.archived_at,version:project.version});await refreshProjects();setDetail(null);})}>{project.archived_at?'Restore project':'Archive project'}</button>{chat&&<><button disabled={busy||!!project.archived_at} onClick={()=>void action(async()=>{const title=window.prompt('Chat title',chat.title);if(title){await api('/chats/'+chat.id,'PATCH',{title,version:chat.version});setChats(await api<Chat[]>('/projects/'+project.id+'/chats'));}})}>Rename chat</button><button disabled={busy||!!project.archived_at} onClick={()=>void action(async()=>{if(!chat.archived_at&&!window.confirm('Archive chat?'))return;await api('/chats/'+chat.id,'PATCH',{archived:!chat.archived_at,version:chat.version});setChats(await api<Chat[]>('/projects/'+project.id+'/chats'));setDetail(null);})}>{chat.archived_at?'Restore chat':'Archive chat'}</button></>}</div></section></div>:!project||!chat||!thread?<div className="welcome"><div className="welcome-mark" aria-hidden="true">✦</div><span className="eyebrow">YOUR CREATIVE SPACE</span><h1>What will you create today?</h1><p>Keep your ideas, product references and conversations together. Start a chat and build your next scene.</p><button className="primary" disabled={busy} onClick={()=>void action(newChat)}>Start a new chat</button><button className="quiet-button" disabled={busy} onClick={()=>navTo('accounts')}>Set up Google accounts</button></div>:<div className="conversation">
  <section className="thread" aria-label="Chat history">{thread.messages.length===0&&<div className="chat-empty"><span className="welcome-mark" aria-hidden="true">✦</span><h1>Start with an idea.</h1><p className="muted">Describe the image, video or answer you want.</p></div>}{(olderMore??thread.hasOlder)&&<button className="quiet-button older-messages" disabled={busy} onClick={()=>void action(loadOlder)}>Load earlier messages</button>}{[...older.filter(m=>!thread.messages.some(x=>x.id===m.id)),...thread.messages].map(m=>{
   const job=jobs.find(j=>j.id===m.job_id),selected=detail?.job.id===m.job_id?detail:null;
   return <div key={m.id} className="chat-turn"><article className={'message '+m.role}><small>{m.role==='user'?'You':m.media_asset_id?'Imported media result':m.job_id?'Assistant':'Assistant note'}</small>{m.media_asset_id?<ChatResult projectId={projectId} assetId={m.media_asset_id} cached={assets.find(a=>a.id===m.media_asset_id)??selected?.assets.find(a=>a.id===m.media_asset_id)}/>:<p dir="auto">{m.content}</p>}{m.role==='assistant'&&!m.media_asset_id&&<button className="quiet-button message-copy" onClick={()=>void action(async()=>{await navigator.clipboard.writeText(m.content);setNotice('Message copied.');})}>Copy</button>}</article>
   {m.role==='user'&&job&&job.state!=='succeeded'&&<ChatRequestState job={job} detail={selected} busy={busy} sending={sending&&!!selected} onInspect={()=>void action(async()=>{setDetail(await api<JobDetail>('/jobs/'+job.id));})} onCheck={()=>void action(()=>apiExecute('check'))} onSendSaved={()=>void action(()=>apiExecute('start'))} onOpen={()=>void action(()=>openRequest(job.state==='prepared'))} onCopy={()=>void action(async()=>{if(selected){await navigator.clipboard.writeText(selected.packet.content);setNotice('Packet copied.');}})} onAction={input=>void action(()=>jobAction(input))} onImport={(file,confirmed)=>void action(()=>importMedia(file,job.id,false,confirmed))} locked={locked} browserAvailable={browser.available} accountDisabled={!!accounts.find(a=>a.id===job.account_id)?.disabled_at} apiConfigured={apiConfigured}/>}
   </div>;
  })}<div ref={endOfThread}/></section>
  <div className="continuity-tools"><button className="quiet-button" disabled={busy} onClick={()=>void action(inspectContinuity)}>View saved context</button>{continuity&&<section className="continuity-preview" aria-label="Saved conversation context"><div className="inline wrap"><strong>Local context snapshot</strong><button className="quiet-button" onClick={()=>setContinuity(null)}>Close</button></div><p className="muted">Saved draft v{continuity.draftVersion} · through message {continuity.throughSequence} · {continuity.referenceCount} references · {continuity.omitted} older turns omitted. No account connection, provider state or media bytes included. Save changes and refresh for a new snapshot.</p><textarea aria-label="Saved context snapshot" readOnly rows={8} dir="auto" value={continuity.content}/><button disabled={busy} onClick={()=>void action(async()=>{await navigator.clipboard.writeText(continuity.content);setNotice('Saved context copied locally.');})}>Copy saved context</button></section>}</div>
  {jobs.length>0&&<div className="advanced-requests"><button className="quiet-button" aria-expanded={advanced} onClick={()=>setAdvanced(v=>!v)}>Request history & advanced tools</button>{advanced&&<JobPanel key={chatId+':'+(detail?.job.id??'none')} jobs={jobs} detail={detail} busy={busy} locked={locked} accountDisabled={!!accounts.find(a=>a.id===detail?.job.account_id)?.disabled_at} projectId={projectId} apiConfigured={apiConfigured} browserAvailable={browser.available} onOpenRequest={copy=>void action(()=>openRequest(copy))} onApiExecute={mode=>void action(()=>apiExecute(mode))} onMediaImport={(file,jobId,confirmed)=>void action(()=>importMedia(file,jobId,false,confirmed))} onSelect={id=>void action(async()=>{setDetail(await api<JobDetail>('/jobs/'+id));})} onAction={input=>void action(()=>jobAction(input))} onCopy={content=>void action(async()=>{await navigator.clipboard.writeText(content);setNotice('Packet copied.');})}/>}</div>}
  <div className="composer-area"><section className="composer" aria-label="Message composer" onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}} onDrop={e=>{if(!e.dataTransfer.files.length)return;e.preventDefault();if(!busy&&!locked)void action(()=>attachFiles(Array.from(e.dataTransfer.files)));}} onPaste={e=>{const files=Array.from(e.clipboardData.files);if(!files.length)return;e.preventDefault();if(!busy&&!locked)void action(()=>attachFiles(files));}}>
   <label className="sr-only" htmlFor="prompt">Prompt draft {dirty?'· unsaved':''}</label><textarea id="prompt" placeholder="Ask anything, or describe your next creation…" rows={3} dir="auto" maxLength={10000} value={text} disabled={locked||busy} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){if(canSend){e.preventDefault();void action(sendMessage);}}}}/>
   {(settings.referenceAssetIds??[]).length>0&&<div className="chips"><small>Draft references ({(settings.referenceAssetIds??[]).length}/8)</small>{(settings.referenceAssetIds??[]).map(id=><button className="chip" key={id} disabled={busy||locked} onClick={()=>toggleReference(id)} title="Remove reference">{assets.find(a=>a.id===id)?.filename??'Unavailable asset'} ×</button>)}</div>}
   <div className="composer-controls"><label className="attach-button" title="Attach files, drop them here or paste images"><span aria-hidden="true">＋</span><span>Attach</span><input aria-label="Attach reference" type="file" multiple accept="image/png,image/jpeg,image/webp,video/mp4,video/webm" disabled={busy||locked||(settings.referenceAssetIds??[]).length>=8} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)void action(()=>attachFiles(files));}}/></label>
   <select aria-label="Operation" value={settings.operation??'text'} disabled={locked||busy} onChange={e=>setSettings({...settings,operation:e.target.value as Settings['operation'],modelLabel:undefined,resolution:undefined,durationSeconds:undefined,aspectRatio:undefined})}><option value="text">Text</option><option value="image">Image</option><option value="video">Video</option></select>
   <select aria-label="Execution mode" value={delivery} disabled={locked||busy} onChange={e=>setDelivery(e.target.value as typeof delivery)}><option value="none">Choose generation connection</option><option value="api" disabled={!apiConfigured}>Direct API · separate billing</option></select>

   <button className="quiet-button" disabled={busy} onClick={()=>navTo('accounts')}>Connections ↗</button></div>
   {settings.operation!=='text'&&settings.operation&&<div className="composer-controls generation-settings"><select aria-label="Aspect ratio" value={settings.aspectRatio??''} disabled={locked||busy} onChange={e=>setSettings({...settings,aspectRatio:(e.target.value||undefined) as Settings['aspectRatio']})}><option value="">Ratio</option><option>9:16</option><option>16:9</option><option>1:1</option></select><input aria-label="Model label" placeholder="Model (optional)" value={settings.modelLabel??''} disabled={locked||busy} maxLength={100} onChange={e=>setSettings({...settings,modelLabel:e.target.value||undefined})}/>{settings.operation==='image'&&<select aria-label="Image size" value={settings.resolution??''} disabled={locked||busy} onChange={e=>setSettings({...settings,resolution:e.target.value||undefined})}><option value="">Size (1K)</option><option>1K</option><option>2K</option><option>4K</option></select>}{settings.operation==='video'&&<><input aria-label="Duration seconds" placeholder="Seconds" type="number" min={1} max={60} value={settings.durationSeconds??''} disabled={locked||busy} onChange={e=>setSettings({...settings,durationSeconds:e.target.value?Number(e.target.value):undefined})}/><input aria-label="Resolution" placeholder="Resolution" maxLength={30} value={settings.resolution??''} disabled={locked||busy} onChange={e=>setSettings({...settings,resolution:e.target.value||undefined})}/></>}</div>}
   {detail&&['succeeded','failed','cancelled'].includes(detail.job.state)&&text===detail.job.prompt&&<button className="quiet-button" disabled={busy||locked} onClick={()=>{setText('');document.getElementById('prompt')?.focus();}}>Start next prompt</button>}
   {instructionsDirty&&<p className="muted">Save project instructions in Context before preparing.</p>}
   <div className="composer-footer"><span className="send-hint">{delivery==='api'?directModels[settings.operation??'text']+' · Separate API billing'+(settings.operation==='video'?' · Estimated output USD '+(Number(settings.durationSeconds??3)*(settings.resolution==='720p'?0.07:0.023)).toFixed(2):''):connectionHint}</span><button className="primary send-button" aria-label={delivery==='api'?'Send (paid API)':'Send'} disabled={!canSend} onClick={()=>void action(sendMessage)}>{sending?'Sending…':'Send ↑'}</button></div>
   {!apiConfigured&&<button className="quiet-button" disabled={busy} onClick={()=>navTo('accounts')}>Configure generation connection</button>}
   {activeRequest&&<p className="muted composer-status">Finish the existing request before sending another message.</p>}
   </section><p className="composer-hint">Enter to send · Shift + Enter for a new line. <button className="text-button" onClick={()=>navTo('accounts')}>Settings</button></p>
   <details className="notes"><summary>Advanced composer</summary><p className="muted">Manual browser requests are optional and never run from Send. They require generation in Google and importing the actual result.</p><label className="muted">Manual account</label><select aria-label="Account alias" value={accountId} disabled={locked||busy} onChange={e=>setAccountId(e.target.value)}><option value="">Google account</option>{accounts.filter(a=>!a.disabled_at).map(a=><option key={a.id} value={a.id}>{a.display_name} · {a.surface}</option>)}</select><div className="inline wrap"><button disabled={busy||locked} onClick={()=>void action(async()=>{await saveDraft();setNotice('Draft saved locally.');})}>Save draft</button><button disabled={busy||locked||instructionsDirty||!accounts.some(a=>a.id===accountId&&!a.disabled_at)||!text.trim()} onClick={()=>void action(async()=>{await prepareJob();setAdvanced(true);})}>Prepare for Google ↑</button>{apiConfigured&&<button disabled={busy||locked||instructionsDirty||!text.trim()} onClick={()=>void action(async()=>{await prepareJob(true);setAdvanced(true);})}>Prepare direct API {settings.operation??'text'}</button>}</div></details>
   <details className="notes"><summary>Conversation notes</summary><div className="inline wrap"><button disabled={busy||locked||!text.trim()} onClick={()=>void action(async()=>{await saveDraft();await api('/chats/'+chatId+'/messages','POST',{role:'user',content:text});await refreshThread();setNotice('Prompt recorded locally.');})}>Record prompt</button></div><label htmlFor="reply">Manual conversation note</label><textarea id="reply" rows={3} dir="auto" maxLength={10000} disabled={locked||busy} value={reply} onChange={e=>setReply(e.target.value)}/><button disabled={busy||locked||!reply.trim()} onClick={()=>void action(async()=>{await api('/chats/'+chatId+'/messages','POST',{role:'assistant',content:reply});setReply('');await refreshThread();setNotice('Reply saved.');})}>Save reply note</button></details>
  </div>
 </div>}
 </main>
 </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
