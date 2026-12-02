import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openDatabase} from '../src/infrastructure/database.ts';
import {workspace} from '../src/application/workspace.ts';
import {createWorkspaceStore} from '../src/infrastructure/workspace-store.ts';
function setup(){
 const db=openDatabase(':memory:'),w=workspace(createWorkspaceStore(db));
 const p=w.createProject('Synthetic','Fixed instruction'),c=w.createChat(String(p.id),'Chat'),a=w.createAccount('First','gemini'),b=w.createAccount('Second','flow');
 const id=String(c.id),accountId=String(a.id),draft=w.saveDraft(id,{text:'Task',settings:{operation:'text'},version:0});
 return {db,w,id,accountId,other:String(b.id),request:{accountId,draftVersion:Number(draft.version),idempotencyKey:randomUUID()}};
}
test('immutable job packet, idempotency and account provenance',()=>{
 const {db,w,id,other,request}=setup();try{
 const first=w.prepareJob(id,request),jid=String(first.job.id);
 assert.equal(first.job.state,'prepared');assert.equal(w.prepareJob(id,request).job.id,jid);
 assert.throws(()=>w.prepareJob(id,{...request,accountId:other}),/different request/);
 assert.equal(w.thread(id).messages.length,1);
 w.appendMessage(id,'user','Later note');
 assert.doesNotMatch(String(w.getJob(jid).packet.content),/Later note/);
 w.actOnJob(jid,'mark_submitted');
 assert.equal(w.recoverJobs(),1);assert.equal(w.getJob(jid).job.state,'needs_reconciliation');
 assert.equal(w.actOnJob(jid,'import_text','Recorded answer').job.state,'succeeded');
 assert.equal(w.actOnJob(jid,'import_text','Recorded answer').job.state,'succeeded');
 assert.throws(()=>w.actOnJob(jid,'import_text','Changed answer'),/different result/);
 const messages=w.thread(id).messages;assert.equal(messages.length,3);assert.equal(messages[2].account_id,request.accountId);assert.equal(messages[2].job_id,jid);
 }finally{db.close();}
});
test('exhausted job remains pinned; restore only confirmed same-account availability',()=>{
 const {db,w,id,accountId,other,request}=setup();try{
 w.observeQuota(accountId,{status:'exhausted'});
 const job=w.prepareJob(id,request).job,jid=String(job.id);assert.equal(job.state,'blocked_quota');
 w.observeQuota(other,{status:'available'});assert.throws(()=>w.actOnJob(jid,'resume'),/same account/);
 assert.equal(w.getJob(jid).job.account_id,accountId);
 w.observeQuota(accountId,{status:'available'});assert.equal(w.actOnJob(jid,'resume').job.state,'prepared');
 w.observeQuota(accountId,{status:'exhausted'});assert.equal(w.getJob(jid).job.state,'blocked_quota');
 assert.equal(w.actOnJob(jid,'cancel').job.state,'cancelled');
 }finally{db.close();}
});
test('a text note cannot complete a media job',()=>{
 const {db,w,id,request}=setup();try{
 const draft=w.saveDraft(id,{text:'Image',settings:{operation:'image'},version:1});
 const job=w.prepareJob(id,{...request,draftVersion:Number(draft.version)}).job,jid=String(job.id);
 w.actOnJob(jid,'mark_submitted');assert.throws(()=>w.actOnJob(jid,'import_text','Not media'),/validated media/);
 assert.equal(w.getJob(jid).job.state,'user_submitted');
 }finally{db.close();}
});

test('explicit quick return records actual text submission and result atomically; repeated prepare reuses active request',()=>{
 const {db,w,id,accountId,request}=setup();try{
  const first=w.prepareJob(id,{...request,reuseActive:true}),jid=String(first.job.id);
  assert.equal(w.prepareJob(id,{...request,idempotencyKey:randomUUID(),reuseActive:true}).job.id,jid);
  assert.equal(w.thread(id).messages.length,1);
  assert.throws(()=>w.actOnJob(jid,'import_text','Actual answer'),/not available/);
  assert.throws(()=>w.actOnJob(jid,'import_text',' ',true),/required/);
  assert.equal(w.getJob(jid).job.state,'prepared');
  const done=w.actOnJob(jid,'import_text','Actual answer',true);
  assert.equal(done.job.state,'succeeded');
  assert.deepEqual(done.events.map(e=>e.to_state),['prepared','user_submitted','succeeded']);
  assert.equal(w.actOnJob(jid,'import_text','Actual answer',true).job.id,jid);
  assert.equal(w.thread(id).messages.length,2);
  assert.equal(w.thread(id).messages.at(-1)?.account_id,accountId);
  assert.notEqual(w.prepareJob(id,{...request,idempotencyKey:randomUUID(),reuseActive:true}).job.id,jid);
 }finally{db.close();}
});
test('quick return cannot complete a disabled, blocked, or direct API job',()=>{
 const {db,w,id,accountId,request}=setup();try{
  const jid=String(w.prepareJob(id,request).job.id);
  w.editAccount(accountId,{disabled:true});
  assert.throws(()=>w.actOnJob(jid,'import_text','Answer',true),/Enable the original/);
  w.editAccount(accountId,{disabled:false});w.observeQuota(accountId,{status:'exhausted'});
  assert.throws(()=>w.actOnJob(jid,'import_text','Answer',true),/not available/);
  assert.equal(w.getJob(jid).job.state,'blocked_quota');
  const draft=w.saveDraft(id,{text:'Video',settings:{operation:'video'},version:1});
  const api=String(w.prepareApiJob(id,{draftVersion:Number(draft.version),idempotencyKey:randomUUID()}).job.id);
  assert.throws(()=>w.actOnJob(api,'import_text','Answer',true),/developer API/);
  const apiAccount=String(w.getJob(api).job.account_id);
  assert.throws(()=>w.prepareJob(id,{accountId:apiAccount,draftVersion:Number(draft.version),idempotencyKey:randomUUID(),reuseActive:true}),/developer API mode/);
 }finally{db.close();}
});
