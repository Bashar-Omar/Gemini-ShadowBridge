import {randomUUID,createHash} from 'node:crypto';
import type {DatabaseSync,SQLInputValue} from 'node:sqlite';
import {DomainError} from '../domain/rules.ts';
import type {Surface} from '../domain/rules.ts';
const now=()=>new Date().toISOString();
import {nextJobState} from '../domain/jobs.ts';
import type {JobState,JobAction} from '../domain/jobs.ts';
import type {Row,WorkspaceStore,HandoffInput,JobCreate,PacketPlan} from '../application/ports.ts';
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
 function snapshot(id:string,accountId:string):HandoffInput{
  const c=chat(id,true),a=account(accountId);
  const draft=requireRow(one('SELECT * FROM drafts WHERE chat_id=?',id));
  const stats=requireRow(one('SELECT COUNT(*) AS n,COALESCE(MAX(sequence),0) AS seq FROM messages WHERE chat_id=?',id));
  const history=all('SELECT role,content FROM messages WHERE chat_id=? ORDER BY sequence DESC LIMIT 12',id).reverse().map(m=>({role:String(m.role),content:String(m.content)}));
  const ins=requireRow(instructions(String(c.project_id)));
  return {account:a,quota:quota(accountId),draft,instructions:String(ins.content),instructionVersionId:String(ins.id),history,total:Number(stats.n),throughSequence:Number(stats.seq)};
 }
 function event(id:string,from:string|null,to:string,reason:string){run('INSERT INTO job_events VALUES(?,?,?,?,?,?)',randomUUID(),id,from,to,reason,now());}
 function change(job:Row,next:JobState,reason:string){run('UPDATE jobs SET state=?,updated_at=? WHERE id=?',next,now(),String(job.id));event(String(job.id),String(job.state),next,reason);}
 function jobDetail(id:string){
  const job=requireRow(one('SELECT * FROM jobs WHERE id=?',id));
  return {job,packet:requireRow(one('SELECT * FROM context_packets WHERE id=?',String(job.context_packet_id))),events:all('SELECT * FROM job_events WHERE job_id=? ORDER BY rowid',id)};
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
 thread(id:string){chat(id);return {messages:all('SELECT * FROM messages WHERE chat_id=? ORDER BY sequence DESC LIMIT 100',id).reverse(),draft:requireRow(one('SELECT * FROM drafts WHERE chat_id=?',id))};},
 saveDraft(id:string,input:{text:string;settings:Record<string,unknown>;version:number}){return tx(()=>{chat(id,true);const old=requireRow(one('SELECT * FROM drafts WHERE chat_id=?',id));version(old,input.version);run('UPDATE drafts SET text=?,settings_json=?,version=version+1,updated_at=? WHERE chat_id=?',input.text,JSON.stringify(input.settings),now(),id);return requireRow(one('SELECT * FROM drafts WHERE chat_id=?',id));});},
 appendMessage(id:string,role:'user'|'assistant',content:string){return tx(()=>{chat(id,true);return addMessage(id,role,content);});},
 accounts:()=>all('SELECT a.*,(SELECT status FROM quota_observations q WHERE q.account_id=a.id ORDER BY observed_at DESC,rowid DESC LIMIT 1) AS quota_status,(SELECT observed_at FROM quota_observations q WHERE q.account_id=a.id ORDER BY observed_at DESC,rowid DESC LIMIT 1) AS quota_observed_at FROM accounts a ORDER BY a.created_at,a.id LIMIT 100'),
 createAccount(name:string,surface:Surface,profileLabel?:string){const id=randomUUID(),t=now();run('INSERT INTO accounts(id,display_name,surface,profile_label,created_at,updated_at) VALUES(?,?,?,?,?,?)',id,name,surface,profileLabel??null,t,t);return requireRow(one('SELECT * FROM accounts WHERE id=?',id));},
 editAccount(id:string,input:{displayName?:string;profileLabel?:string;confirmed?:boolean;disabled?:boolean}){return tx(()=>{const a=requireRow(one('SELECT * FROM accounts WHERE id=?',id));run('UPDATE accounts SET display_name=?,profile_label=?,confirmation=?,disabled_at=?,updated_at=? WHERE id=?',input.displayName??String(a.display_name),input.profileLabel??(a.profile_label as string|null),input.confirmed===undefined?String(a.confirmation):input.confirmed?'user_confirmed':'unconfirmed',input.disabled===undefined?(a.disabled_at as string|null):input.disabled?now():null,now(),id);return requireRow(one('SELECT * FROM accounts WHERE id=?',id));});},
 observeQuota(id:string,input:{status:'unknown'|'available'|'exhausted';remaining?:number;unit?:string}){return tx(()=>{
  account(id);const qid=randomUUID();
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
  const planned=plan(snap),jid=randomUUID(),pid=randomUUID(),t=now(),settings=JSON.parse(String(snap.draft.settings_json));
  run('INSERT INTO context_packets(id,chat_id,instruction_version_id,through_sequence,content,sha256,omitted,created_at) VALUES(?,?,?,?,?,?,?,?)',pid,id,snap.instructionVersionId,snap.throughSequence,planned.content,hash(planned.content),planned.omitted,t);
  run('INSERT INTO jobs(id,chat_id,account_id,account_label,surface,context_packet_id,mode,operation,prompt,settings_json,draft_version,state,idempotency_key,request_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',jid,id,input.accountId,String(snap.account.display_name),String(snap.account.surface),pid,'manual_google',settings.operation??'text',String(snap.draft.text),String(snap.draft.settings_json),input.draftVersion,planned.state,input.idempotencyKey,requestHash,t,t);
  event(jid,null,planned.state,planned.state==='blocked_quota'?'Recorded quota exhausted':'Manual context prepared');
  addMessage(id,'user',String(snap.draft.text),jid,input.accountId,'handoff');
  return jobDetail(jid);
 });},
 listJobs(id:string){chat(id);return all('SELECT * FROM jobs WHERE chat_id=? ORDER BY created_at DESC,rowid DESC LIMIT 50',id);},
 getJob(id:string){return jobDetail(id);},
 actOnJob(id:string,action:JobAction,content?:string){return tx(()=>{
  const job=jobDetail(id).job,accountId=String(job.account_id),chatId=String(job.chat_id);
  chat(chatId,true);
  if(action==='import_text'&&job.state==='succeeded'){
   const old=one("SELECT content FROM messages WHERE job_id=? AND role='assistant'",id);
   if(old?.content===content)return jobDetail(id);
   throw new DomainError('IDEMPOTENCY_CONFLICT','A different result is already recorded.',409);
  }
  if(action==='mark_submitted'&&job.state==='user_submitted')return jobDetail(id);
  const next=nextJobState(job.state as JobState,action,{quota:quota(accountId)?.status,disabled:!!account(accountId).disabled_at,operation:job.operation});
  if(action==='import_text'){
   if(!content?.trim())throw new DomainError('EMPTY_RESULT','A text result is required.');
   addMessage(chatId,'assistant',content,id,accountId,'imported_text');
  }
  change(job,next,action==='report_failed'?String(content??'User reported failure'):action);
  return jobDetail(id);
 });},
 recoverJobs(){return tx(()=>{
  const pending=all("SELECT * FROM jobs WHERE state='user_submitted'");
  for(const job of pending)change(job,'needs_reconciliation','Restart: external outcome is not known');
  return pending.length;
 });}
 };
}
