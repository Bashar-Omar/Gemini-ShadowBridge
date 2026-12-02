import {useState} from 'react';
import {MediaPreview} from './MediaPanel.tsx';
import {mediaUrl} from './media.ts';
import type {Asset,ReferenceSnapshot} from './media.ts';
export type Job={id:string;account_id:string;account_label:string;surface:'gemini'|'flow';operation:'text'|'image'|'video';state:string;prompt:string;created_at:string};
export type JobDetail={job:Job;packet:{content:string;omitted:number;sha256:string;through_sequence:number;manifest_json:string};assets:Asset[];events:{id:string;to_state:string;reason:string;created_at:string}[]};
export type JobAction={action:'mark_submitted';confirmedIdentity:true}|{action:'resume'|'cancel'}|{action:'import_text'|'report_failed';content:string};
export function JobPanel({jobs,detail,busy,locked,accountDisabled,onSelect,onAction,onCopy,onMediaImport,projectId}:{jobs:Job[];detail:JobDetail|null;busy:boolean;locked:boolean;accountDisabled:boolean;onSelect:(id:string)=>void;onAction:(input:JobAction)=>void;onCopy:(text:string)=>void;onMediaImport:(file:File,jobId:string)=>void;projectId:string}){
 const [result,setResult]=useState('');
 const j=detail?.job;
 const manifest:ReferenceSnapshot[]=detail?JSON.parse(detail.packet.manifest_json):[];
 return <section className="panel job-panel" aria-label="Job history">
  <h2>Manual jobs</h2><p className="muted">Stored context snapshots. No remote submission or live provider status.</p>
  {jobs.length===0?<p className="muted">Prepare your first request to create a job.</p>:<div className="job-list">{jobs.map(job=><button className={'job-row '+(job.id===j?.id?'selected':'')} key={job.id} disabled={busy} onClick={()=>{setResult('');onSelect(job.id);}}><strong>{job.operation} · {job.account_label}</strong><span>{job.state.replaceAll('_',' ')}</span><small>{job.prompt.slice(0,90)}</small></button>)}</div>}
  {detail&&j&&<div className="handoff"><h3>{j.operation} · {j.state.replaceAll('_',' ')}</h3><p>Account: {j.account_label} · {j.surface} · {detail.packet.omitted} omitted turns</p><p className="muted">Immutable context through message {detail.packet.through_sequence}. Account cannot be changed for this job.</p>
   {j.state==='blocked_quota'&&<p className="error">Paused: recorded quota exhausted. Restore availability on this same account before resuming.</p>}
   {j.state==='needs_reconciliation'&&<p className="error">External outcome unknown after restart. Check Google history before recording a result or failure.</p>}
   {accountDisabled&&<p className="error">This account alias is disabled. New submission is unavailable.</p>}
   {manifest.length>0&&<div className="reference-list"><h4>Saved reference manifest</h4><p className="muted">Attach these originals manually in Google. Compatibility and availability must be verified.</p>{manifest.map(ref=><p key={ref.id}><a href={mediaUrl(projectId,ref.id,true)} download={ref.filename}>{ref.filename}</a> · {ref.review}<br/><small className="hash">{ref.sha256}</small></p>)}</div>}<textarea aria-label="Saved context packet" rows={8} dir="auto" readOnly value={detail.packet.content}/>
   <div className="inline wrap"><button disabled={busy} onClick={()=>onCopy(detail.packet.content)}>Copy packet</button>
   {j.state==='prepared'&&!accountDisabled&&!locked&&<><a href={j.surface==='gemini'?'https://gemini.google.com/':'https://labs.google/fx/tools/flow'} target="_blank" rel="noopener noreferrer">Open official Google site</a><button disabled={busy} onClick={()=>{if(window.confirm('Confirm that you verified '+j.account_label+' in Google and submitted this request yourself.'))onAction({action:'mark_submitted',confirmedIdentity:true});}}>Mark submitted by me</button></>}
   {j.state==='blocked_quota'&&<button disabled={busy||locked||accountDisabled} onClick={()=>onAction({action:'resume'})}>Resume same account</button>}
   {(j.state==='prepared'||j.state==='blocked_quota')&&<button disabled={busy||locked} onClick={()=>{if(window.confirm('Cancel this unsubmitted local job?'))onAction({action:'cancel'});}}>Cancel</button>}</div>
   {(j.state==='user_submitted'||j.state==='needs_reconciliation')&&<div>
    {j.operation==='text'?<><label htmlFor="job-result">Actual text result (paste from Google)</label><textarea id="job-result" rows={4} dir="auto" value={result} maxLength={10000} onChange={e=>setResult(e.target.value)}/><button disabled={busy||locked||!result.trim()} onClick={()=>onAction({action:'import_text',content:result})}>Import text result</button></>:<label className="file-label">Import downloaded {j.operation} result<input aria-label="Import job result" type="file" accept={j.operation==='image'?'image/png,image/jpeg,image/webp':'video/mp4,video/webm'} disabled={busy||locked} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)onMediaImport(file,j.id);}}/></label>}
    <button disabled={busy||locked} onClick={()=>{const content=window.prompt('Describe the observed provider failure (not an assumed outcome).');if(content?.trim())onAction({action:'report_failed',content});}}>Record observed failure</button>
   </div>}
   {detail.assets.map(asset=><div key={asset.id}><h4>Imported result · {asset.filename}</h4><MediaPreview asset={asset}/></div>)}
   <details><summary>State history ({detail.events.length})</summary>{detail.events.map(e=><p key={e.id} className="muted">{e.to_state.replaceAll('_',' ')} · {e.reason}<br/><small>{e.created_at}</small></p>)}</details>
  </div>}
 </section>;
}
