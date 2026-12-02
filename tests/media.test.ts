import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,readdirSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../src/infrastructure/database.ts';
import {createWorkspaceStore} from '../src/infrastructure/workspace-store.ts';
import {workspace} from '../src/application/workspace.ts';
import {createMediaFiles} from '../src/infrastructure/media-files.ts';
import {createApp} from '../src/server/app.ts';
import {png,webp,mp4,webm,jpeg} from './fixtures/media.ts';
import {limits,byteRange} from '../src/domain/media.ts';
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
async function* stream(bytes:Buffer){yield bytes.subarray(0,7);yield bytes.subarray(7);}
async function setup(caps=limits){
 const dir=mkdtempSync(join(tmpdir(),'sb-media-')),db=openDatabase(join(dir,'db.sqlite')),w=workspace(createWorkspaceStore(db));
 const p=String(w.createProject('Synthetic','Keep exact product').id),q=String(w.createProject('Other','Separate').id),c=String(w.createChat(p,'Scene').id),a=String(w.createAccount('Test alias','flow').id);
 const root=join(dir,'media'),media=await createMediaFiles(root,w,caps);
 const cleanup=()=>{db.close();rmSync(dir,{recursive:true,force:true});};
 function job(operation:'image'|'video'|'text',references:string[]=[]){
  const draft=w.saveDraft(c,{text:'Synthetic generation',settings:{operation,referenceAssetIds:references},version:Number(w.thread(c).draft.version)});
  return String(w.prepareJob(c,{accountId:a,draftVersion:Number(draft.version),idempotencyKey:randomUUID()}).job.id);
 }
 return {dir,db,w,p,q,c,a,root,media,cleanup,job};
}
test('real raster import, hash dedupe, safe names, project scoping and immutable reference manifest',async()=>{
 const x=await setup();try{
  const a=await x.media.import(x.p,'../evil.svg',stream(png));
  assert.equal(a.filename,'evil.png');assert.equal(a.mime,'image/png');assert.equal(a.sha256,digest(png));
  assert.equal((await x.media.import(x.p,'another.png',stream(png))).id,a.id);
  const other=await x.media.import(x.q,'other.png',stream(png));
  assert.notEqual(other.id,a.id);assert.equal(x.w.storageBytes(),png.length);
  assert.equal(readdirSync(join(x.root,'blobs')).length,1);
  assert.deepEqual(readFileSync((await x.media.open(x.p,a.id)).path),png);
  await assert.rejects(x.media.open(x.q,a.id),/not found/i);
  assert.throws(()=>x.w.saveDraft(x.c,{text:'x',settings:{referenceAssetIds:[other.id]},version:0}),/not found/i);
  x.w.reviewAsset(x.p,a.id,{review:'approved',note:'Keep packaging'});
  const jid=x.job('image',[a.id]),packet=x.w.getJob(jid).packet;
  assert.match(String(packet.content),/Keep packaging/);assert.match(String(packet.content),/REFERENCE MANIFEST/);assert.equal(JSON.parse(String(packet.manifest_json))[0].sha256,a.sha256);
  x.w.reviewAsset(x.p,a.id,{review:'rejected',note:'Changed later',archived:true});
  assert.equal(x.w.getJob(jid).packet.content,packet.content);
  assert.throws(()=>x.w.prepare(x.c,x.a),/Archived/);
  assert.equal(x.w.getJob(jid).job.account_id,x.a);
 }finally{x.cleanup();}
});
test('actual MP4 completion, correct job state and provenance, duplicate result, wrong kind and project',async()=>{
 const x=await setup();try{
  const j=x.job('video');
  await assert.rejects(x.media.import(x.p,'video.mp4',stream(mp4),j),/submitted/);
  x.w.actOnJob(j,'mark_submitted');x.w.recoverJobs();
  await assert.rejects(x.media.import(x.p,'wrong.png',stream(png),j),/type does not match/);
  await assert.rejects(x.media.import(x.q,'video.mp4',stream(mp4),j),/not found/i);
  assert.equal(x.w.getJob(j).job.state,'needs_reconciliation');
  const asset=await x.media.import(x.p,'video.mp4',stream(mp4),j);
  assert.equal(x.w.getJob(j).job.state,'succeeded');assert.equal(asset.account_id,x.a);assert.equal(asset.sha256,digest(mp4));
  assert.equal(x.w.getJob(j).assets[0].id,asset.id);
  assert.equal(x.w.thread(x.c).messages.at(-1)?.media_asset_id,asset.id);
  assert.equal((await x.media.import(x.p,'repeat.mp4',stream(mp4),j)).id,asset.id);
  assert.equal(x.w.thread(x.c).messages.length,2);
  assert.deepEqual(readFileSync((await x.media.open(x.p,asset.id)).path),mp4);
  assert.equal(readdirSync(join(x.root,'staging')).length,0);
 }finally{x.cleanup();}
});
test('empty, spoofed, truncated, oversize, interrupted and total quota rejection leave no partial rows/files',async()=>{
 const x=await setup({image:80,video:2000,total:100});try{
  for(const bytes of [Buffer.alloc(0),Buffer.from('<svg/>'),png.subarray(0,-2),mp4.subarray(0,100),Buffer.from('<html>bad</html>')])await assert.rejects(x.media.import(x.p,'spoof.png',stream(bytes)));
  await assert.rejects(x.media.import(x.p,'huge.mp4',stream(Buffer.alloc(2001))),/limit/i);
  async function* broken(){yield png.subarray(0,12);throw new Error('Disconnected');}
  await assert.rejects(x.media.import(x.p,'interrupted.png',broken()),/Disconnected/);
  assert.equal(x.w.listAssets(x.p).length,0);assert.deepEqual(readdirSync(join(x.root,'staging')),[]);assert.deepEqual(readdirSync(join(x.root,'blobs')),[]);
  await x.media.import(x.p,'small.png',stream(png));
  await assert.rejects(x.media.import(x.p,'other.webp',stream(webp)),/quota/i);
  assert.equal(x.w.storageBytes(),png.length);
 }finally{x.cleanup();}
});
test('startup removes only app-owned orphan files; missing blob never serves stale bytes',async()=>{
 const x=await setup();try{
  const a=await x.media.import(x.p,'image.png',stream(png));
  const orphan='a'.repeat(64),part=randomUUID()+'.part';
  writeFileSync(join(x.root,'blobs',orphan),'orphan');writeFileSync(join(x.root,'staging',part),'partial');writeFileSync(join(x.root,'staging','leave.txt'),'untouched');
  const reopened=await createMediaFiles(x.root,x.w);
  assert.deepEqual(readdirSync(join(x.root,'blobs')),[a.sha256]);assert.deepEqual(readdirSync(join(x.root,'staging')),['leave.txt']);
  unlinkSync(join(x.root,'blobs',a.sha256));
  await assert.rejects(reopened.open(x.p,a.id),/missing or changed/);
  assert.equal(x.w.listAssets(x.p).length,1);
 }finally{x.cleanup();}
});
test('HTTP binary upload, private media cookie, byte range, invalid origin and project',async()=>{
 const x=await setup();const app=createApp(x.w,{port:4317,dist:'dist',media:x.media});const host='127.0.0.1:4317',origin='http://'+host;
 try{
  const session=await app.inject({url:'/api/v1/session',headers:{host}}),token=session.json().data.token,cookie=String(session.headers['set-cookie']).split(';')[0],auth={host,'x-shadowbridge-session':token};
  const url='/api/v1/projects/'+x.p+'/assets?filename=fixture.png';
  const upload=await app.inject({method:'POST',url,headers:{...auth,origin,'content-type':'application/octet-stream'},payload:png});
  assert.equal(upload.statusCode,200,upload.body);
  const a=upload.json().data,media='/api/v1/media/'+x.p+'/'+a.id;
  assert.equal((await app.inject({url:media,headers:{host}})).statusCode,401);
  assert.equal((await app.inject({url:media,headers:{host,cookie,'sec-fetch-site':'same-site'}})).statusCode,401);
  const response=await app.inject({url:media,headers:{host,cookie,'sec-fetch-site':'same-origin',range:'bytes=0-7'}});
  assert.equal(response.statusCode,206,response.body);assert.deepEqual(response.rawPayload,png.subarray(0,8));assert.equal(response.headers['content-range'],'bytes 0-7/'+png.length);
  assert.equal((await app.inject({url:media,headers:{...auth,range:'bytes=999-'}})).statusCode,416);
  const download=await app.inject({url:media+'?download=1',headers:auth});assert.equal(download.statusCode,200);assert.deepEqual(download.rawPayload,png);assert.match(String(download.headers['content-disposition']),/^attachment/);
  assert.equal((await app.inject({url:'/api/v1/media/'+x.q+'/'+a.id,headers:auth})).statusCode,404);
  assert.equal((await app.inject({method:'POST',url,headers:{...auth,origin:'http://evil.example','content-type':'application/octet-stream'},payload:png})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url,headers:{...auth,origin,'content-type':'application/octet-stream'},payload:Buffer.from('wrong')})).statusCode,422);
 }finally{await app.close();x.cleanup();}
});
test('range parsing supports suffix/open end and rejects multiple or invalid ranges',()=>{
 assert.deepEqual(byteRange('bytes=-10',100),{start:90,end:99});assert.deepEqual(byteRange('bytes=90-',100),{start:90,end:99});assert.deepEqual(byteRange('bytes=0-999',100),{start:0,end:99});
 for(const value of ['bytes=100-','bytes=0-1,3-5','bytes=10-2','bytes=-0','items=0-1'])assert.throws(()=>byteRange(value,100),/range/i);
});

test('all five supported signatures accept actual synthetic fixtures and preserve exact bytes',async()=>{
 const x=await setup();try{
  for(const [bytes,mime] of [[png,'image/png'],[jpeg,'image/jpeg'],[webp,'image/webp'],[mp4,'video/mp4'],[webm,'video/webm']] as const){
   const a=await x.media.import(x.p,'sample.bin',stream(bytes));
   assert.equal(a.mime,mime);assert.equal(a.sha256,digest(bytes));assert.deepEqual(readFileSync((await x.media.open(x.p,a.id)).path),bytes);
  }
  assert.equal(x.w.listAssets(x.p).length,5);
 }finally{x.cleanup();}
});

test('attested result import stays prepared after invalid bytes and atomically completes with correct media',async()=>{
 const x=await setup();try{
  const j=x.job('video');
  await assert.rejects(x.media.import(x.p,'bad.mp4',stream(Buffer.from('bad')),j,'manual',true));
  await assert.rejects(x.media.import(x.p,'wrong.png',stream(png),j,'manual',true),/type does not match/);
  await assert.rejects(x.media.import(x.q,'other.mp4',stream(mp4),j,'manual',true),/not found/i);
  assert.equal(x.w.getJob(j).job.state,'prepared');assert.equal(x.w.getJob(j).events.length,1);
  assert.equal(x.w.listAssets(x.p).length,0);
  const a=await x.media.import(x.p,'video.mp4',stream(mp4),j,'manual',true);
  const done=x.w.getJob(j);assert.equal(done.job.state,'succeeded');
  assert.deepEqual(done.events.map(e=>e.to_state),['prepared','user_submitted','succeeded']);
  assert.equal(a.account_id,x.a);
  assert.equal((await x.media.import(x.p,'again.mp4',stream(mp4),j,'manual',true)).id,a.id);
  assert.equal(x.w.thread(x.c).messages.length,2);
 }finally{x.cleanup();}
});

test('HTTP quick result confirmation is strict, scoped and never silently confirms an ordinary upload',async()=>{
 const x=await setup(),app=createApp(x.w,{port:4317,dist:'dist',media:x.media});
 const host='127.0.0.1:4317',origin='http://'+host;
 try{
  const token=(await app.inject({url:'/api/v1/session',headers:{host}})).json().data.token;
  const headers={host,origin,'x-shadowbridge-session':token,'content-type':'application/octet-stream'};
  const j=x.job('video'),url='/api/v1/projects/'+x.p+'/assets?filename=clip.mp4&jobId='+j;
  const upload=(path:string,payload:Buffer=mp4)=>app.inject({method:'POST',url:path,headers,payload});
  assert.equal((await upload(url)).statusCode,422);
  assert.equal((await upload(url+'&confirmedIdentity=false')).statusCode,400);
  assert.equal((await upload('/api/v1/projects/'+x.p+'/assets?filename=clip.mp4&confirmedIdentity=true')).statusCode,400);
  assert.equal((await upload(url+'&confirmedIdentity=true',png)).statusCode,422);
  assert.equal(x.w.getJob(j).job.state,'prepared');
  const done=await upload(url+'&confirmedIdentity=true');
  assert.equal(done.statusCode,200,done.body);assert.equal(x.w.getJob(j).job.state,'succeeded');
  assert.equal(x.w.thread(x.c).messages.length,2);
 }finally{await app.close();x.cleanup();}
});
