import {useEffect,useState} from 'react';
import {api} from './api.ts';
import {MediaPreview} from './MediaPanel.tsx';
import type {Asset} from './media.ts';
import type {Job,JobDetail,JobAction} from './JobPanel.tsx';

export function ChatResult({projectId,assetId,cached}:{projectId:string;assetId:string;cached?:Asset}){
 const [loaded,setLoaded]=useState<Asset|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{let current=true;if(!cached){api<Asset>('/projects/'+projectId+'/assets/'+assetId).then(a=>{if(current)setLoaded(a);}).catch(()=>{if(current)setFailed(true);});}return()=>{current=false;};},[projectId,assetId,cached]);
 const asset=cached??(loaded?.id===assetId?loaded:null);
 return asset?<MediaPreview key={asset.id} asset={asset}/>:<p className="muted">{failed?'Saved media unavailable.':'Loading saved media…'}</p>;
}
export function ChatRequestState({job,detail,busy,sending,onInspect,onCheck,onSendSaved,onOpen,onCopy,onAction,onImport,locked,browserAvailable,accountDisabled,apiConfigured}:{job:Job;detail:JobDetail|null;busy:boolean;sending:boolean;onInspect:()=>void;onCheck:()=>void;onSendSaved:()=>void;onOpen:()=>void;onCopy:()=>void;onAction:(input:JobAction)=>void;onImport:(file:File,confirmed?:true)=>void;locked:boolean;browserAvailable:boolean;accountDisabled:boolean;apiConfigured:boolean}){
 const [answer,setAnswer]=useState('');
 const ar=detail?.apiRun,apiJob=!!(job.api_status||ar),status=ar?.status??job.api_status??job.state;
 const pending=apiJob&&['ready','dispatching','pending','unknown'].includes(status);
 const manualReady=!apiJob&&['prepared','user_submitted','needs_reconciliation'].includes(job.state);
 const disabled=busy||locked;
 return <div className="inline-request" aria-label="Assistant request status">
 <div className="assistant-label"><span className="assistant-mark" aria-hidden="true">✦</span><strong>{apiJob?'Gemini':'Google browser'}</strong></div>
 {apiJob&&pending&&<p role="status" className="muted">{sending?'Generating…':status==='ready'?'Not sent yet.':status==='pending'?(ar?.error_code==='FILE_PROCESSING'?'Google generated the video and is preparing the file.':'Google is generating your result.'):status==='dispatching'?'Request in progress. Do not resend.':'Result not confirmed. Do not send it again until the original outcome is known.'}</p>}
 {apiJob&&status==='failed'&&<div role="alert" className="error"><strong>{ar?.error_code??'Generation failed.'}</strong><p>{ar?.error_code?.startsWith('HTTP_429')?'Google rejected the request because of a usage limit or capacity issue. Nothing was sent to another account. Check your project limits before a new generation.':ar?.error_code==='HTTP_402'?'Google reported a payment requirement. Check your project billing.':ar?.error_code==='HTTP_401'||ar?.error_code==='HTTP_403'?'Google did not authorize this request. Check the API connection and model permission.':'Check the Google API project before sending again.'}</p><a href="https://aistudio.google.com/rate-limit" target="_blank" rel="noopener noreferrer">Check Google API limits ↗</a></div>}
 {status==='cancelled'&&<p className="muted">Request cancelled.</p>}
 {detail&&ar?.status==='ready'&&!sending&&<button className="primary" disabled={disabled||!apiConfigured} onClick={onSendSaved}>Send saved request (paid API)</button>}
 {detail&&ar?.interaction_id&&['pending','unknown'].includes(status)&&<button disabled={disabled||!apiConfigured} onClick={onCheck}>Check result</button>}
 {manualReady&&<p className="muted">Manual request: not sent to Google by ShadowBridge. Open Google only if you want to finish this request manually.</p>}
 {job.state==='blocked_quota'&&<p className="error">Account limit reached. Restore availability on this account first.</p>}
 {!detail&&!['cancelled'].includes(status)&&<button className="quiet-button" disabled={busy} onClick={onInspect}>View request</button>}
 {detail&&manualReady&&<><div className="inline wrap"><button disabled={busy} onClick={onCopy}>Copy prompt</button>{browserAvailable&&<button disabled={disabled||accountDisabled} onClick={onOpen}>{job.state==='prepared'?'Open manually ↗':'Reopen manually ↗'}</button>}{!browserAvailable&&<a href={job.surface==='flow'?'https://labs.google/fx/tools/flow':'https://gemini.google.com/'} target="_blank" rel="noopener noreferrer">Open Google ↗</a>}</div>
 <p className="muted">Importing confirms that you submitted this request yourself in Google with {job.account_label} and this is its actual result.</p>
 {job.operation==='text'?<><textarea aria-label="Paste actual Google answer" rows={3} dir="auto" maxLength={10000} value={answer} disabled={disabled} onChange={e=>setAnswer(e.target.value)} placeholder="Paste the actual answer from Google"/><button disabled={disabled||!answer.trim()||(job.state==='prepared'&&accountDisabled)} onClick={()=>onAction({action:'import_text',content:answer,...(job.state==='prepared'?{confirmedIdentity:true as const}:{})})}>Import actual answer from {job.account_label}</button></>:<label className="file-label">Import actual {job.operation} from {job.account_label}<input aria-label="Import actual Google media" type="file" accept={job.operation==='image'?'image/png,image/jpeg,image/webp':'video/mp4,video/webm'} disabled={disabled||(job.state==='prepared'&&accountDisabled)} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)onImport(file,job.state==='prepared'?true:undefined);}}/></label>}</>}
 {detail&&!apiJob&&job.state==='prepared'&&<button className="quiet-button" disabled={disabled||accountDisabled} onClick={()=>onAction({action:'mark_submitted',confirmedIdentity:true})}>I submitted in Google — still waiting</button>}
 {detail&&job.state==='blocked_quota'&&<button disabled={disabled||accountDisabled} onClick={()=>onAction({action:'resume'})}>Resume same account</button>}
 {detail&&['prepared','blocked_quota'].includes(job.state)&&(!apiJob||status==='ready')&&<button className="quiet-button" disabled={disabled} onClick={()=>onAction({action:'cancel'})}>Cancel unsent request</button>}
 </div>;
}
