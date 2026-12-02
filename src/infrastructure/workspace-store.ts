import {randomUUID,createHash} from 'node:crypto';
import type {DatabaseSync,SQLInputValue} from 'node:sqlite';
import {DomainError} from '../domain/rules.ts';
import {omniModel} from '../domain/omni.ts';
import type {ApiRunPublic} from '../domain/omni.ts';
import {kind} from '../domain/media.ts';
import type {AssetRecord,MediaBlob,ReferenceSnapshot} from '../domain/media.ts';
import type {Surface} from '../domain/rules.ts';
const now=()=>new Date().toISOString();
import {nextJobState} from '../domain/jobs.ts';
import type {JobState,JobAction} from '../domain/jobs.ts';
import type {Row,WorkspaceStore,HandoffInput,ConversationContext,JobCreate,PacketPlan} from '../application/ports.ts';
export function createWorkspaceStore(db:DatabaseSync):WorkspaceStore{
 const all=(sql:string,...args:SQLInputValue[])=>db.prepare(sql).all(...args) as Row[];
 const one=(sql:string,...args:SQLInputValue[])=>db.prepare(sql).get(...args) as Row|undefined;
 const run=(sql:string,...args:SQLInputValue[])=>db.prepare(sql).run(...args);
 function requireRow(row:Row|undefined){if(!row)throw new DomainError('NOT_FOUND','Record not found.',404);return row;}
 function project(id:string,active=false){const p=requireRow(one('SELECT * FROM projects WHERE id=?',id));if(active&&p.archived_at)throw new DomainError('ARCHIVED','Restore the project first.');return p;}
 function chat(id:string,active=false){const c=requireRow(one('SELECT * FROM chats WHERE id=?',id));if(active){project(String(c.project_id),true);if(c.archived_at)throw new DomainError('ARCHIVED','Restore the chat first.');}return c;}
 function tx<T>(fn:()=>T){db.exec('BEGIN IMMEDIATE');try{const value=fn();db.exec('COMMIT');return value;}catch(e){db.exec('ROLLBACK');throw e;}}
 function version(row:Row,expected:number){if(row.version!==expected)throw new DomainError('VERSION_CONFLICT','Reload before editing.',409);}
 function instructions(id:string){return one('SELECT * FROM instruction_versions WHERE project_id=? ORDER BY version DESC LIMIT 1',id);}
 const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
 function quota(id:string){return one('SELECT * FROM quota_observations WHERE account_id=? ORDER BY observed_at DESC,rowid DESC LIMIT 1',id);}
 function account(id:string){return requireRow(one('SELECT * FROM accounts WHERE id=?',id));}
 const assetQuery='SELECT a.*,b.bytes,b.mime FROM assets a JOIN asset_blobs b ON a.sha256=b.sha256';
 function asset(projectId:string,assetId:string):AssetRecord{return requireRow(one(assetQuery+' WHERE a.project_id=? AND a.id=?',projectId,assetId)) as AssetRecord;}
 function references(projectId:string,settings:Record<string,unknown>):ReferenceSnapshot[]{
  const ids=settings.referenceAssetIds??[];
  if(!Array.isArray(ids)||ids.length>8||new Set(ids).size!==ids.length)throw new DomainError('INVALID_REFERENCE','Select at most eight distinct project assets.');
  return ids.map(id=>{if(typeof id!=='string')throw new DomainError('INVALID_REFERENCE','Invalid reference.');const a=asset(projectId,id);
    if(a.archived_at)throw new DomainError('INVALID_REFERENCE','Archived assets cannot be selected.');
    return {id:a.id,filename:a.filename,sha256:a.sha256,mime:a.mime,review:a.review,note:a.note};
  });
 }
 function allowAttestedSubmission(job:Row,confirmedIdentity?:true){
  if(confirmedIdentity!==true||job.state!=='prepared')return false;
  const aid=String(job.account_id);
  if(account(aid).disabled_at)throw new DomainError('ACCOUNT_DISABLED','Enable the original account before confirming submission.');
  if(quota(aid)?.status==='exhausted')throw new DomainError('QUOTA_BLOCKED','Recorded quota is exhausted. Verify availability on the original account.',429);
  return true;
 }
 function validateImport(projectId:string,jobId?:string,source:'manual'|'api'='manual',confirmedIdentity?:true){
  project(projectId,true);
  if(!jobId){if(confirmedIdentity)throw new DomainError('INVALID_IMPORT','Result confirmation requires a request.');return;}
  const job=requireRow(one('SELECT j.*,c.project_id,c.archived_at FROM jobs j JOIN chats c ON j.chat_id=c.id WHERE j.id=? AND c.project_id=?',jobId,projectId));
  const apiRun=one('SELECT status FROM api_runs WHERE job_id=?',jobId);
  if((source==='api')!==!!apiRun)throw new DomainError('IMPORT_SOURCE','Use the correct execution workflow.');
  if(apiRun&&!['dispatching','pending','unknown','completed'].includes(String(apiRun.status)))throw new DomainError('INVALID_TRANSITION','API run is not eligible for result import.');
  if(job.archived_at)throw new DomainError('ARCHIVED','Restore the chat first.');
  if(confirmedIdentity&&source==='api')throw new DomainError('IMPORT_SOURCE','API results cannot be manually confirmed.');
  const attested=source==='manual'&&allowAttestedSubmission(job,confirmedIdentity);
  if(job.operation==='text'||(!attested&&!['user_submitted','needs_reconciliation','succeeded'].includes(String(job.state))))throw new DomainError('INVALID_TRANSITION','Only submitted or reconciling media jobs accept media.');
 }
 function conversationContext(id:string,active=false):ConversationContext{
  const c=chat(id,active);
  const draft=requireRow(one('SELECT * FROM drafts WHERE chat_id=?',id));
  const stats=requireRow(one('SELECT COUNT(*) AS n,COALESCE(MAX(sequence),0) AS seq FROM messages WHERE chat_id=?',id));
  const history=all('SELECT role,content FROM messages WHERE chat_id=? ORDER BY sequence DESC LIMIT 12',id).reverse().map(m=>({role:String(m.role),content:String(m.content)}));
  const ins=requireRow(instructions(String(c.project_id)));
  return {draft,instructions:String(ins.content),instructionVersionId:String(ins.id),history,total:Number(stats.n),throughSequence:Number(stats.seq),references:references(String(c.project_id),JSON.parse(String(draft.settings_json)))};
 }
 function snapshot(id:string,accountId:string):HandoffInput{return {...conversationContext(id,true),account:account(accountId),quota:quota(accountId)};}
 function messagePage(id:string,before?:number){
  chat(id);
  const rows=all("SELECT m.*,(SELECT a.id FROM assets a WHERE a.job_id=m.job_id AND m.role='assistant') AS media_asset_id FROM messages m WHERE m.chat_id=?"+(before===undefined?'':' AND m.sequence<?')+' ORDER BY m.sequence DESC LIMIT 101',id,...(before===undefined?[]:[before]));
  return {messages:rows.slice(0,100).reverse(),hasOlder:rows.length>100};
 }
 function event(id:string,from:string|null,to:string,reason:string){run('INSERT INTO job_events VALUES(?,?,?,?,?,?)',randomUUID(),id,from,to,reason,now());}
 function change(job:Row,next:JobState,reason:string){run('UPDATE jobs SET state=?,updated_at=? WHERE id=?',next,now(),String(job.id));event(String(job.id),String(job.state),next,reason);}
 function jobDetail(id:string){
  const job=requireRow(one('SELECT * FROM jobs WHERE id=?',id));
  return {job,packet:requireRow(one('SELECT * FROM context_packets WHERE id=?',String(job.context_packet_id))),events:all('SELECT * FROM job_events WHERE job_id=? ORDER BY rowid',id),assets:all(assetQuery+' WHERE a.job_id=?',id) as AssetRecord[],apiRun:(one('SELECT model,status,interaction_id,error_code FROM api_runs WHERE job_id=?',id)??null) as ApiRunPublic|null};
 }
 function addMessage(id:string,role:'user'|'assistant',content:string,jobId?:string,accountId?:string,source='manual_note'){
  const seq=Number(one('SELECT COALESCE(MAX(sequence),0)+1 AS next FROM messages WHERE chat_id=?',id)?.next),mid=randomUUID(),t=now();
  run('INSERT INTO messages(id,chat_id,sequence,role,content,created_at,job_id,account_id,source) VALUES(?,?,?,?,?,?,?,?,?)',mid,id,seq,role,content,t,jobId??null,accountId??null,source);
  run('UPDATE chats SET updated_at=? WHERE id=?',t,id);
  return requireRow(one('SELECT * FROM messages WHERE id=?',mid));
 }
 return {
 projects:()=>all('SELECT * FROM projects ORDER BY updated_at DESC,id DESC LIMIT 100'),
 createProject(name:string,content:string){return tx(()=>{const id=randomUUID(),t=now();run('INSERT INTO projects(id,name,created_at,updated_at) VALUES(?,?,?,?)',id,name,t,t);run('INSERT INTO instruction_versions VALUES(?,?,?,?,?)',randomUUID(),id,1,content,t);return project(id);});},
 editProject(id:string,input:{name?:string;archived?:boolean;version:number}){return tx(()=>{const p=project(id);version(p,input.version);const archived=input.archived===undefined?p.archived_at:input.archived?now():null;run('UPDATE projects SET name=?,archived_at=?,updated_at=?,version=version+1 WHERE id=?',input.name??String(p.name),archived as string|null,now(),id);return project(id);});},
 instructions(id:string){project(id);return instructions(id);},
 saveInstructions(id:string,content:string,expected:number){return tx(()=>{project(id,true);const old=instructions(id);if(old?.version!==expected)throw new DomainError('VERSION_CONFLICT','Instructions changed; reload.',409);run('INSERT INTO instruction_versions VALUES(?,?,?,?,?)',randomUUID(),id,expected+1,content,now());return instructions(id);});},
 chats(id:string){project(id);return all('SELECT * FROM chats WHERE project_id=? ORDER BY updated_at DESC,id DESC LIMIT 100',id);},
 createChat(id:string,title:string){return tx(()=>{project(id,true);const cid=randomUUID(),t=now();run('INSERT INTO chats(id,project_id,title,created_at,updated_at) VALUES(?,?,?,?,?)',cid,id,title,t,t);run('INSERT INTO drafts(chat_id,updated_at) VALUES(?,?)',cid,t);return chat(cid);});},
 editChat(id:string,input:{title?:string;archived?:boolean;version:number}){return tx(()=>{const c=chat(id);project(String(c.project_id),true);version(c,input.version);const archived=input.archived===undefined?c.archived_at:input.archived?now():null;run('UPDATE chats SET title=?,archived_at=?,updated_at=?,version=version+1 WHERE id=?',input.title??String(c.title),archived as string|null,now(),id);return chat(id);});},
 thread(id:string){return {...messagePage(id),draft:requireRow(one('SELECT * FROM drafts WHERE chat_id=?',id))};},
 olderMessages(id:string,before:number){if(!Number.isSafeInteger(before)||before<1)throw new DomainError('INVALID_CURSOR','Invalid message cursor.',400);return messagePage(id,before);},
 conversationContext(id:string){return tx(()=>conversationContext(id));},
 saveDraft(id:string,input:{text:string;settings:Record<string,unknown>;version:number}){return tx(()=>{const c=chat(id,true);references(String(c.project_id),input.settings);const old=requireRow(one('SELECT * FROM drafts WHERE chat_id=?',id));version(old,input.version);run('UPDATE drafts SET text=?,settings_json=?,version=version+1,updated_at=? WHERE chat_id=?',input.text,JSON.stringify(input.settings),now(),id);return requireRow(one('SELECT * FROM drafts WHERE chat_id=?',id));});},
 appendMessage(id:string,role:'user'|'assistant',content:string){return tx(()=>{chat(id,true);return addMessage(id,role,content);});},
 accounts:()=>all('SELECT a.*,(SELECT status FROM quota_observations q WHERE q.account_id=a.id ORDER BY observed_at DESC,rowid DESC LIMIT 1) AS quota_status,(SELECT observed_at FROM quota_observations q WHERE q.account_id=a.id ORDER BY observed_at DESC,rowid DESC LIMIT 1) AS quota_observed_at FROM accounts a WHERE a.api_only=0 ORDER BY a.created_at,a.id LIMIT 100'),
 createAccount(name:string,surface:Surface,profileLabel?:string){const id=randomUUID(),t=now();run('INSERT INTO accounts(id,display_name,surface,profile_label,created_at,updated_at) VALUES(?,?,?,?,?,?)',id,name,surface,profileLabel??null,t,t);return requireRow(one('SELECT * FROM accounts WHERE id=?',id));},
 editAccount(id:string,input:{displayName?:string;profileLabel?:string;confirmed?:boolean;disabled?:boolean}){return tx(()=>{const a=requireRow(one('SELECT * FROM accounts WHERE id=?',id));if(a.api_only)throw new DomainError('API_ACCOUNT','Developer API alias is managed separately.');run('UPDATE accounts SET display_name=?,profile_label=?,confirmation=?,disabled_at=?,updated_at=? WHERE id=?',input.displayName??String(a.display_name),input.profileLabel??(a.profile_label as string|null),input.confirmed===undefined?String(a.confirmation):input.confirmed?'user_confirmed':'unconfirmed',input.disabled===undefined?(a.disabled_at as string|null):input.disabled?now():null,now(),id);return requireRow(one('SELECT * FROM accounts WHERE id=?',id));});},
 observeQuota(id:string,input:{status:'unknown'|'available'|'exhausted';remaining?:number;unit?:string}){return tx(()=>{
  if(account(id).api_only)throw new DomainError('API_ACCOUNT','Developer API quota is not consumer quota.');const qid=randomUUID();
  run('INSERT INTO quota_observations VALUES(?,?,?,?,?,?,?)',qid,id,input.status,input.remaining??null,input.unit??null,now(),'manual');
  if(input.status==='exhausted')for(const job of all("SELECT * FROM jobs WHERE account_id=? AND state='prepared'",id))change(job,'blocked_quota','User recorded exhausted quota');
  return requireRow(one('SELECT * FROM quota_observations WHERE id=?',qid));
 });},
 handoffInput(id:string,accountId:string){return tx(()=>snapshot(id,accountId));},
 createJob(id:string,input:JobCreate,plan:(snapshot:HandoffInput)=>PacketPlan){return tx(()=>{
  chat(id,true);
  const requestHash=hash(JSON.stringify([input.accountId,input.draftVersion]));
  const old=one('SELECT * FROM jobs WHERE chat_id=? AND idempotency_key=?',id,input.idempotencyKey);
  if(old){
   if(old.request_hash!==requestHash)throw new DomainError('IDEMPOTENCY_CONFLICT','Key already belongs to a different request.',409);
   return jobDetail(String(old.id));
  }
  const snap=snapshot(id,input.accountId);
  version(snap.draft,input.draftVersion);
  const planned=plan(snap);
  if(input.reuseActive){
   const active=one("SELECT id FROM jobs WHERE chat_id=? AND account_id=? AND draft_version=? AND state IN ('prepared','blocked_quota','user_submitted','needs_reconciliation') ORDER BY rowid DESC LIMIT 1",id,input.accountId,input.draftVersion);
   if(active)return jobDetail(String(active.id));
  }
  const jid=randomUUID(),pid=randomUUID(),t=now(),settings=JSON.parse(String(snap.draft.settings_json));
  run('INSERT INTO context_packets(id,chat_id,instruction_version_id,through_sequence,content,sha256,omitted,created_at) VALUES(?,?,?,?,?,?,?,?)',pid,id,snap.instructionVersionId,snap.throughSequence,planned.content,hash(planned.content),planned.omitted,t);
  run('UPDATE context_packets SET manifest_json=? WHERE id=?',JSON.stringify(snap.references),pid);
  for(const ref of snap.references)run('INSERT INTO packet_assets VALUES(?,?,?)',pid,ref.id,ref.sha256);
  run('INSERT INTO jobs(id,chat_id,account_id,account_label,surface,context_packet_id,mode,operation,prompt,settings_json,draft_version,state,idempotency_key,request_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',jid,id,input.accountId,String(snap.account.display_name),String(snap.account.surface),pid,'manual_google',settings.operation??'text',String(snap.draft.text),String(snap.draft.settings_json),input.draftVersion,planned.state,input.idempotencyKey,requestHash,t,t);
  if(snap.account.api_only)run('INSERT INTO api_runs(job_id,model,status,created_at,updated_at) VALUES(?,?,?,?,?)',jid,planned.apiModel??omniModel,'ready',t,t);
  event(jid,null,planned.state,snap.account.api_only?'Developer API context prepared (no submission)':planned.state==='blocked_quota'?'Recorded quota exhausted':'Manual context prepared');
  addMessage(id,'user',String(snap.draft.text),jid,input.accountId,'handoff');
  return jobDetail(jid);
 });},
 listJobs(id:string){chat(id);return all('SELECT j.*,ar.status AS api_status FROM jobs j LEFT JOIN api_runs ar ON ar.job_id=j.id WHERE j.chat_id=? ORDER BY j.created_at DESC,j.rowid DESC LIMIT 50',id);},
 getJob(id:string){return jobDetail(id);},
 assertChatActive(id:string){chat(id,true);},
 actOnJob(id:string,action:JobAction,content?:string,confirmedIdentity?:true){return tx(()=>{
  const job=jobDetail(id).job,accountId=String(job.account_id),chatId=String(job.chat_id);
  chat(chatId,true);
  const apiRun=one('SELECT status FROM api_runs WHERE job_id=?',id);
  if(apiRun){
   if(action==='cancel'&&apiRun.status==='ready'&&job.state==='prepared'){run("UPDATE api_runs SET status='cancelled',updated_at=? WHERE job_id=?",now(),id);change(job,'cancelled','Unsubmitted developer API job cancelled');return jobDetail(id);}
   throw new DomainError('API_WORKFLOW','Use developer API controls for this job.');
  }
  if(action==='import_text'&&job.state==='succeeded'){
   const old=one("SELECT content FROM messages WHERE job_id=? AND role='assistant'",id);
   if(old?.content===content)return jobDetail(id);
   throw new DomainError('IDEMPOTENCY_CONFLICT','A different result is already recorded.',409);
  }
  if(action==='mark_submitted'&&job.state==='user_submitted')return jobDetail(id);
  if(action==='import_text'&&allowAttestedSubmission(job,confirmedIdentity)){
   if(job.operation!=='text')throw new DomainError('MEDIA_REQUIRED','Image and video jobs require a validated media import.');
   if(!content?.trim())throw new DomainError('EMPTY_RESULT','A text result is required.');
   change(job,'user_submitted','User confirmed actual submission and original account when importing result');
   job.state='user_submitted';
  }
  const next=nextJobState(job.state as JobState,action,{quota:quota(accountId)?.status,disabled:!!account(accountId).disabled_at,operation:job.operation});
  if(action==='import_text'){
   if(!content?.trim())throw new DomainError('EMPTY_RESULT','A text result is required.');
   addMessage(chatId,'assistant',content,id,accountId,'imported_text');
  }
  change(job,next,action==='report_failed'?String(content??'User reported failure'):action);
  return jobDetail(id);
 });},
 listAssets(projectId:string,before?:string){
  project(projectId);
  const cursor=before?asset(projectId,before):null;
  return all(assetQuery+' WHERE a.project_id=?'+(cursor?' AND (a.created_at<? OR (a.created_at=? AND a.id<?))':'')+' ORDER BY a.created_at DESC,a.id DESC LIMIT 100',...([projectId,...(cursor?[cursor.created_at,cursor.created_at,cursor.id]:[])])) as AssetRecord[];
 },
 getAsset(projectId:string,id:string){return asset(projectId,id);},
 getBlob(hash:string){return one('SELECT sha256,bytes,mime FROM asset_blobs WHERE sha256=?',hash) as MediaBlob|undefined;},
 storageBytes(){return Number(one('SELECT COALESCE(SUM(bytes),0) AS n FROM asset_blobs')?.n);},
 assetHashes(){return all('SELECT sha256 FROM asset_blobs').map(r=>String(r.sha256));},
 validateImport,
 commitAsset(projectId:string,blob:MediaBlob,filename:string,jobId?:string,source:'manual'|'api'='manual',confirmedIdentity?:true){return tx(()=>{
  validateImport(projectId,jobId,source,confirmedIdentity);
  const job=jobId?jobDetail(jobId).job:undefined;
  if(job&&kind(blob.mime)!==job.operation)throw new DomainError('WRONG_MEDIA_KIND','File type does not match job operation.');
  const old=jobId?one(assetQuery+' WHERE a.job_id=?',jobId):one(assetQuery+" WHERE a.project_id=? AND a.sha256=? AND a.role='reference'",projectId,blob.sha256);
  if(old){if(old.sha256!==blob.sha256)throw new DomainError('IDEMPOTENCY_CONFLICT','This job already has a different result.',409);return old as AssetRecord;}
  if(job?.state==='succeeded')throw new DomainError('INVALID_TRANSITION','Completed job has no matching media result.');
  const prior=one('SELECT * FROM asset_blobs WHERE sha256=?',blob.sha256);
  if(prior&&(prior.bytes!==blob.bytes||prior.mime!==blob.mime))throw new DomainError('STORAGE_CONFLICT','Stored blob metadata mismatch.',409);
  if(!prior)run('INSERT INTO asset_blobs VALUES(?,?,?,?)',blob.sha256,blob.bytes,blob.mime,now());
  const aid=randomUUID();
  run('INSERT INTO assets(id,project_id,sha256,filename,role,job_id,account_id,created_at) VALUES(?,?,?,?,?,?,?,?)',aid,projectId,blob.sha256,filename,jobId?'output':'reference',jobId??null,job?String(job.account_id):null,now());
  if(job&&jobId){
   if(source==='manual'&&allowAttestedSubmission(job,confirmedIdentity)){
    change(job,'user_submitted','User confirmed actual submission and original account when importing result');
    job.state='user_submitted';
   }
   // Existing source CHECK remains unchanged: asset provenance lives in assets and linked job.
   addMessage(String(job.chat_id),'assistant',(source==='api'?'Generated via Gemini Developer API: ':'Imported media: ')+filename+' (asset '+aid+')',jobId,String(job.account_id),'imported_text');
   if(source==='api')run("UPDATE api_runs SET status='completed',error_code=NULL,updated_at=? WHERE job_id=?",now(),jobId);
   change(job,'succeeded',source==='api'?'Developer API result signature and hash validated':'User-imported media signature and hash validated');
  }
  return asset(projectId,aid);
 });},
 reviewAsset(projectId:string,assetId:string,input:{review?:AssetRecord['review'];note?:string;archived?:boolean}){return tx(()=>{
  project(projectId,true);const a=asset(projectId,assetId);
  run('UPDATE assets SET review=?,note=?,archived_at=? WHERE id=?',input.review??a.review,input.note??a.note,input.archived===undefined?a.archived_at:input.archived?now():null,assetId);
  return asset(projectId,assetId);
 });},
 developerAccount(){return tx(()=>{
  const old=one('SELECT * FROM accounts WHERE api_only=1');if(old)return old;
  const id=randomUUID(),t=now();run("INSERT INTO accounts(id,display_name,surface,created_at,updated_at,api_only) VALUES(?,?,'gemini',?,?,1)",id,'Gemini Developer API (separate billing)',t,t);return account(id);
 });},
 apiRunInternal(jobId:string){
  const detail=jobDetail(jobId),c=chat(String(detail.job.chat_id),true);
  const ar=requireRow(one('SELECT key_fingerprint FROM api_runs WHERE job_id=?',jobId));
  return {detail,projectId:String(c.project_id),fingerprint:ar.key_fingerprint as string|null};
 },
 beginApi(jobId:string,fingerprint:string){return tx(()=>{
  const job=jobDetail(jobId).job;chat(String(job.chat_id),true);
  const ar=requireRow(one('SELECT * FROM api_runs WHERE job_id=?',jobId));
  if(ar.status!=='ready'||job.state!=='prepared')throw new DomainError('ALREADY_DISPATCHED','This request has already been dispatched or cancelled. No second generation will be sent.',409);
  run("UPDATE api_runs SET status='dispatching',key_fingerprint=?,updated_at=? WHERE job_id=?",fingerprint,now(),jobId);
  change(job,'user_submitted','Developer API dispatch recorded before network request (not manual submission)');
 });},
 completeApiText(jobId:string,content:string){return tx(()=>{
  const job=jobDetail(jobId).job;chat(String(job.chat_id),true);
  const ar=requireRow(one('SELECT * FROM api_runs WHERE job_id=?',jobId));
  if(job.operation!=='text'||!['pending','unknown','dispatching'].includes(String(ar.status))||!['user_submitted','needs_reconciliation'].includes(String(job.state)))throw new DomainError('INVALID_TRANSITION','API text result is not eligible.');
  if(!content.trim()||content.length>100000)throw new DomainError('API_TEXT_LIMIT','Missing or oversized API text result.');
  addMessage(String(job.chat_id),'assistant',content,jobId,String(job.account_id),'imported_text');
  run("UPDATE api_runs SET status='completed',error_code=NULL,updated_at=? WHERE job_id=?",now(),jobId);
  change(job,'succeeded','Developer API text result saved');
 });},
 updateApi(jobId:string,input:{status:'pending'|'unknown'|'failed';interactionId?:string;errorCode?:string}){return tx(()=>{
  const job=jobDetail(jobId).job,ar=requireRow(one('SELECT * FROM api_runs WHERE job_id=?',jobId));
  if(!['dispatching','pending','unknown'].includes(String(ar.status)))throw new DomainError('INVALID_TRANSITION','API job is not active.');
  if(ar.interaction_id&&input.interactionId&&ar.interaction_id!==input.interactionId)throw new DomainError('API_ID_CONFLICT','Unexpected interaction ID.',409);
  run('UPDATE api_runs SET status=?,interaction_id=COALESCE(interaction_id,?),error_code=?,updated_at=? WHERE job_id=?',input.status,input.interactionId??null,input.errorCode??null,now(),jobId);
  const target=input.status==='failed'?'failed':input.status==='unknown'?'needs_reconciliation':'user_submitted';
  if(job.state!==target)change(job,target,'Developer API '+input.status+(input.errorCode?' ('+input.errorCode+')':''));
 });},
 recoverJobs(){return tx(()=>{
  run("UPDATE api_runs SET status='unknown',error_code='RESTART_BEFORE_ID',updated_at=? WHERE status='dispatching' AND interaction_id IS NULL",now());
  run("UPDATE api_runs SET status='pending',updated_at=? WHERE status='dispatching' AND interaction_id IS NOT NULL",now());
  const pending=all("SELECT * FROM jobs WHERE state='user_submitted'");
  for(const job of pending)change(job,'needs_reconciliation','Restart: external outcome is not known');
  return pending.length;
 });}
 };
}
