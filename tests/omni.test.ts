import test from 'node:test';import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';import {mkdtempSync,rmSync,readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {openDatabase} from '../src/infrastructure/database.ts';import {createWorkspaceStore} from '../src/infrastructure/workspace-store.ts';import {workspace} from '../src/application/workspace.ts';import {createMediaFiles} from '../src/infrastructure/media-files.ts';import {executeOmni} from '../src/application/execute-omni.ts';import {createApp} from '../src/server/app.ts';import {omniSettings,omniModel,directModels,directSpec} from '../src/domain/omni.ts';import {png,mp4} from './fixtures/media.ts';
async function setup(){
 const dir=mkdtempSync(join(tmpdir(),'sb-api-')),db=openDatabase(join(dir,'db.sqlite')),w=workspace(createWorkspaceStore(db)),media=await createMediaFiles(join(dir,'media'),w);
 const p=String(w.createProject('Synthetic','Preserve packaging').id),c=String(w.createChat(p,'Scene').id);
 async function* ref(){yield png;}
 const asset=await media.import(p,'reference.png',ref());
 const d=w.saveDraft(c,{text:'Generate a demo',settings:{operation:'video',aspectRatio:'9:16',durationSeconds:3,resolution:'360p',referenceAssetIds:[asset.id]},version:0});
 const req={draftVersion:Number(d.version),idempotencyKey:randomUUID()};
 const j=w.prepareApiJob(c,req);
 return {dir,db,w,media,p,c,asset,req,jid:String(j.job.id),cleanup(){db.close();rmSync(dir,{recursive:true,force:true});}};
}
const completed={id:'v1_fixture',status:'completed',steps:[{type:'model_output',content:[{type:'video',mime_type:'video/mp4',data:mp4.toString('base64')}]}]};
const json=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
test('official REST request includes verified refs and settings; real media persisted; duplicate dispatch blocked',async()=>{
 const x=await setup();let count=0;
 try{
 assert.equal(x.w.accounts().length,0);assert.equal(x.w.prepareApiJob(x.c,x.req).job.id,x.jid);
 assert.throws(()=>x.w.actOnJob(x.jid,'mark_submitted'),/developer API controls/);
 const executor=executeOmni(x.w,x.media,'synthetic-key',async(input,init)=>{
  count++;assert.equal(String(input),'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(init?.method,'POST');assert.equal(new Headers(init?.headers).get('x-goog-api-key'),'synthetic-key');
  const body=JSON.parse(String(init?.body));assert.equal(body.model,omniModel);assert.equal(body.response_format.duration,'3s');assert.equal(body.response_format.delivery,'uri');
  assert.equal(body.response_format.resolution,'360p');assert.equal(body.input[0].data,png.toString('base64'));assert.match(body.input[1].text,/Preserve packaging/);
  return json(completed);
 });
 const result=await executor.execute(x.jid,'start');
 assert.equal(result.apiRun?.status,'completed');assert.equal(result.job.state,'succeeded');
 assert.equal(result.apiRun?.interaction_id,'v1_fixture');assert.equal(result.assets.length,1);assert.equal(result.assets[0].mime,'video/mp4');
 assert.deepEqual(readFileSync((await x.media.open(x.p,result.assets[0].id)).path),mp4);
 assert.match(String(x.w.thread(x.c).messages.at(-1)?.content),/Developer API/);
 assert.ok(!JSON.stringify(result).includes('synthetic-key'));
 await assert.rejects(executor.execute(x.jid,'start'),/resend/);assert.equal(count,1);
 }finally{x.cleanup();}
});
test('pending interaction is retrieved after recovery with same key; never new POST',async()=>{
 const x=await setup();const calls:string[]=[];
 try{
 const transport:typeof fetch=async(input,init)=>{calls.push(init?.method??'');return init?.method==='POST'?json({id:'v1_fixture',status:'in_progress'}):json(completed);};
 const executor=executeOmni(x.w,x.media,'same-key',transport);
 assert.equal((await executor.execute(x.jid,'start')).apiRun?.status,'pending');x.w.recoverJobs();
 assert.equal(x.w.getJob(x.jid).job.state,'needs_reconciliation');
 await assert.rejects(executeOmni(x.w,x.media,'other-key',transport).execute(x.jid,'check'),/original/);
 assert.equal((await executor.execute(x.jid,'check')).apiRun?.status,'completed');assert.deepEqual(calls,['POST','GET']);
 }finally{x.cleanup();}
});
test('429 pauses further dispatch; uncertain network failure without ID cannot be resent or marked successful manually',async()=>{
 for(const fail of ['quota','network']){
  const x=await setup();let calls=0;
  try{
   const executor=executeOmni(x.w,x.media,'fake-key',async()=>{calls++;if(fail==='network')throw new Error('offline');return json({},429);});
   const result=await executor.execute(x.jid,'start');
   assert.equal(result.apiRun?.status,fail==='quota'?'failed':'unknown');
   await assert.rejects(executor.execute(x.jid,'start'),/resend/);
   await assert.rejects(executor.execute(x.jid,'check'),/No recoverable/);
   async function* bytes(){yield mp4;}
   await assert.rejects(x.media.import(x.p,'fake.mp4',bytes(),x.jid),/correct execution/);
   assert.equal(calls,1);
  }finally{x.cleanup();}
 }
});
test('local HTTP consent gate: preparation does not generate; explicit billing acknowledgement required',async()=>{
 const x=await setup();let calls=0;const executor=executeOmni(x.w,x.media,'local-test',async()=>{calls++;return json(completed);});
 const app=createApp(x.w,{port:4317,dist:'dist',media:x.media,omni:executor});const host='127.0.0.1:4317',origin='http://'+host;
 try{
 const s=await app.inject({url:'/api/v1/session',headers:{host}});
 const headers={host,origin,'x-shadowbridge-session':s.json().data.token};
 const endpoint='/api/v1/jobs/'+x.jid+'/api-execute';
 assert.equal((await app.inject({method:'POST',url:endpoint,headers,payload:{action:'start',acceptBilling:false}})).statusCode,400);
 assert.equal(calls,0);
 const r=await app.inject({method:'POST',url:endpoint,headers,payload:{action:'start',acceptBilling:true}});
 assert.equal(r.statusCode,200,r.body);assert.equal(r.json().data.apiRun.status,'completed');assert.equal(calls,1);
 }finally{await app.close();x.cleanup();}
});
test('video settings enforce documented duration/ratio and restricted initial resolution',()=>{
 assert.deepEqual(omniSettings({operation:'video'}),{type:'video',aspect_ratio:'9:16',duration:'3s',resolution:'360p'});
 for(const bad of [{operation:'text'},{operation:'video',durationSeconds:16},{operation:'video',aspectRatio:'1:1'},{operation:'video',resolution:'4k'},{operation:'video',modelLabel:'veo'}])assert.throws(()=>omniSettings(bad));
});

test('429 structured quota classification and payment error never store raw upstream text',async()=>{
 for(const [response,status,code] of [
  [{error:{message:'SECRET-DONT-STORE',details:[{'@type':'type.googleapis.com/google.rpc.QuotaFailure',violations:[{quotaValue:'0'}]}]}},429,'HTTP_429_ZERO_QUOTA'],
  [{error:{details:[{'@type':'type.googleapis.com/google.rpc.QuotaFailure',violations:[{quotaMetric:'generate_content_free_tier_requests'}]}]}},429,'HTTP_429_FREE_TIER'],
  [{error:{message:'SECRET-DONT-STORE'}},402,'HTTP_402']
 ] as const){
  const x=await setup();try{
   const exec=executeOmni(x.w,x.media,'synthetic-key',async()=>json(response,status));
   const r=await exec.execute(x.jid,'start');assert.equal(r.apiRun?.status,'failed');assert.equal(r.apiRun?.error_code,code);assert.ok(!JSON.stringify(r).includes('SECRET-DONT-STORE'));
  }finally{x.cleanup();}
 }
});
test('UI connection is session-only, protected, never echoes the key and disconnects without a network call',async()=>{
 const x=await setup();const app=createApp(x.w,{port:4317,dist:'dist',media:x.media});const host='127.0.0.1:4317',origin='http://'+host;
 try{
  const s=await app.inject({url:'/api/v1/session',headers:{host}});
  const headers={host,origin,'x-shadowbridge-session':s.json().data.token};
  const key='synthetic_local_key_123456789';
  const url='/api/v1/developer-api/key';
  assert.equal((await app.inject({method:'PUT',url,headers:{host,origin},payload:{key}})).statusCode,401);
  assert.equal((await app.inject({method:'PUT',url,headers:{...headers,origin:'https://evil.example'},payload:{key}})).statusCode,403);
  const r=await app.inject({method:'PUT',url,headers,payload:{key}});assert.equal(r.statusCode,200);assert.deepEqual(r.json().data,{configured:true,verified:false});assert.ok(!r.body.includes(key));
  assert.equal((await app.inject({url:'/api/v1/developer-api',headers})).json().data.configured,true);
  assert.equal((await app.inject({method:'DELETE',url,headers})).json().data.configured,false);
  assert.equal((await app.inject({url:'/api/v1/developer-api',headers})).json().data.configured,false);
 }finally{await app.close();x.cleanup();}
});

test('direct text and image use the pinned model, explicit consent and durable actual output',async()=>{
 for(const operation of ['text','image'] as const){
  const x=await setup();try{
   const d=x.w.saveDraft(x.c,{text:'Creative task',settings:{operation,referenceAssetIds:[x.asset.id],...(operation==='image'?{aspectRatio:'1:1',resolution:'2K'}:{})},version:1});
   const j=x.w.prepareApiJob(x.c,{draftVersion:Number(d.version),idempotencyKey:randomUUID()}),jid=String(j.job.id);
   assert.equal(j.apiRun?.model,directModels[operation]);
   let calls=0;
   const executor=executeOmni(x.w,x.media,'synthetic-key',async(_url,init)=>{
    calls++;assert.equal(init?.method,'POST');const body=JSON.parse(String(init?.body));
    assert.equal(body.model,directModels[operation]);assert.equal(body.response_format.type,operation);assert.equal(body.input[0].data,png.toString('base64'));
    if(operation==='image'){assert.equal(body.response_format.image_size,'2K');assert.equal(body.response_format.aspect_ratio,'1:1');}
    return json({id:'v1_'+operation,status:'completed',steps:[{type:'model_output',content:[operation==='text'?{type:'text',text:'Actual creative answer'}:{type:'image',mime_type:'image/png',data:png.toString('base64')}]}]});
   });
   assert.equal(calls,0);
   const result=await executor.execute(jid,'start');assert.equal(result.apiRun?.status,'completed');assert.equal(result.job.state,'succeeded');
   if(operation==='text'){assert.equal(result.assets.length,0);assert.equal(x.w.thread(x.c).messages.at(-1)?.content,'Actual creative answer');}
   else{assert.equal(result.assets[0].mime,'image/png');assert.deepEqual(readFileSync((await x.media.open(x.p,result.assets[0].id)).path),png);}
   await assert.rejects(executor.execute(jid,'start'),/resend/);assert.equal(calls,1);
  }finally{x.cleanup();}
 }
});
test('model checks send only GET metadata, classify errors and do not create jobs or reveal key',async()=>{
 const x=await setup();try{
  const calls:string[]=[];
  const executor=executeOmni(x.w,x.media,'private-test-key',async(url,init)=>{
   assert.equal(init?.method,'GET');assert.equal(init?.body,undefined);
   const model=String(url).split('/').at(-1)!;calls.push(model);
   return model===directModels.video?json({error:{message:'private-test-key'}},403):json({name:'models/'+model});
  });
  const app=createApp(x.w,{port:4317,dist:'dist',media:x.media,omni:executor});const host='127.0.0.1:4317',origin='http://'+host;
  try{
   const token=(await app.inject({url:'/api/v1/session',headers:{host}})).json().data.token;
   const headers={host,origin,'x-shadowbridge-session':token};
   const path='/api/v1/developer-api/check-models';
   assert.equal((await app.inject({url:path,method:'POST',headers:{host,origin},payload:{}})).statusCode,401);
   const r=await app.inject({url:path,method:'POST',headers,payload:{}});assert.equal(r.statusCode,200,r.body);
   assert.deepEqual(calls,Object.values(directModels));assert.deepEqual(r.json().data.map((m:{status:string})=>m.status),['metadata_available','metadata_available','unverified']);
   assert.equal(r.json().data[2].error,'HTTP_403');assert.ok(!r.body.includes('private-test-key'));assert.equal(x.w.listJobs(x.c).length,1);
  }finally{await app.close();}
 }finally{x.cleanup();}
});
test('direct model settings reject mismatched operations and invalid image sizes',()=>{
 assert.equal(directSpec({}).model,directModels.text);
 assert.equal(directSpec({operation:'image'}).model,directModels.image);
 assert.throws(()=>directSpec({operation:'image',resolution:'720p'}),/image size/);
 assert.throws(()=>directSpec({operation:'text',modelLabel:omniModel}),/leave model label/);
});

test('URI video delivery validates metadata and streams original bytes into the existing media store',async()=>{
 const x=await setup();const calls:string[]=[];
 try{
  const executor=executeOmni(x.w,x.media,'synthetic-key',async(url,init)=>{
   calls.push(String(url));assert.equal(init?.redirect,'error');assert.equal(new Headers(init?.headers).get('x-goog-api-key'),'synthetic-key');
   if(init?.method==='POST')return json({id:'v1_uri',status:'completed',steps:[{type:'model_output',content:[{type:'video',mime_type:'video/mp4',uri:'https://generativelanguage.googleapis.com/v1beta/files/video-123:download?alt=media'}]}]});
   if(String(url).endsWith('/files/video-123'))return json({name:'files/video-123',state:'ACTIVE',mimeType:'video/mp4',sizeBytes:String(mp4.length)});
   assert.equal(String(url),'https://generativelanguage.googleapis.com/v1beta/files/video-123:download?alt=media');
   return new Response(Uint8Array.from(mp4),{headers:{'Content-Type':'video/mp4','Content-Length':String(mp4.length)}});
  });
  const r=await executor.execute(x.jid,'start');
  assert.equal(r.apiRun?.status,'completed');assert.deepEqual(readFileSync((await x.media.open(x.p,r.assets[0].id)).path),mp4);assert.equal(calls.length,3);
  await assert.rejects(executor.execute(x.jid,'start'),/resend/);assert.equal(calls.length,3);
 }finally{x.cleanup();}
});
test('URI processing and retrieval failures preserve the original interaction; no arbitrary URL or second generation',async()=>{
 for(const scenario of ['processing','foreign','download-rejected','oversize']){
  const x=await setup();let posts=0,gets=0;
  try{
   const executor=executeOmni(x.w,x.media,'synthetic-key',async(url,init)=>{
    const u=String(url);
    if(init?.method==='POST'){posts++;return json({id:'v1_fixture',status:'completed',steps:[{type:'model_output',content:[{type:'video',mime_type:'video/mp4',uri:scenario==='foreign'?'https://evil.example/files/video-123':'files/video-123'}]}]});}
    gets++;assert.ok(u.startsWith('https://generativelanguage.googleapis.com/'));
    if(u.endsWith('/interactions/v1_fixture'))return json(completed);
    if(u.endsWith('/files/video-123'))return json({name:'files/video-123',mimeType:'video/mp4',state:scenario==='processing'?'PROCESSING':'ACTIVE',sizeBytes:scenario==='oversize'?String(251*1024*1024):String(mp4.length)});
    assert.equal(scenario,'download-rejected');return json({},403);
   });
   const r=await executor.execute(x.jid,'start');
   assert.equal(r.apiRun?.status,scenario==='processing'?'pending':'unknown');
   assert.equal(r.apiRun?.interaction_id,'v1_fixture');assert.equal(r.assets.length,0);
   if(scenario==='foreign')assert.equal(gets,0);
   assert.equal((await executor.execute(x.jid,'check')).apiRun?.status,'completed');assert.equal(posts,1);
  }finally{x.cleanup();}
 }
});
