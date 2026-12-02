import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,symlinkSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {randomUUID} from 'node:crypto';
import {createChromeLauncher,browserEnvironment} from '../src/infrastructure/chrome-launcher.ts';
import {openDatabase} from '../src/infrastructure/database.ts';
import {createWorkspaceStore} from '../src/infrastructure/workspace-store.ts';
import {workspace} from '../src/application/workspace.ts';
import {createApp} from '../src/server/app.ts';
test('browser profiles use a stable separate directory per account, fixed official URLs and no secrets in child environment',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'sb-browser-launch-'));const binary=join(dir,'fake-chrome');writeFileSync(binary,'test');
 const calls:{path:string;args:string[]}[]=[];
 try{
  const launcher=createChromeLauncher(join(dir,'profiles'),[{name:'Chrome',path:binary}],async(path,args)=>{calls.push({path,args});});
  const a=randomUUID(),b=randomUUID();
  assert.equal((await launcher.status()).available,true);
  await launcher.open(a,'gemini');await launcher.open(b,'flow');await launcher.open(a,'gemini');
  assert.equal(calls[0].args[0],calls[2].args[0]);assert.notEqual(calls[0].args[0],calls[1].args[0]);
  assert.equal(calls[0].args.at(-1),'https://gemini.google.com/');assert.equal(calls[1].args.at(-1),'https://labs.google/fx/tools/flow');
  assert.equal(calls[0].args.length,3);assert.ok(calls.every(c=>c.path===binary));
  assert.deepEqual(browserEnvironment({PATH:'path',GEMINI_API_KEY:'secret',NODE_OPTIONS:'--bad',HOME:'home'}),{PATH:'path',HOME:'home'});
  await assert.rejects(launcher.open('../bad','gemini'),/Invalid account/);
  const outside=join(dir,'outside');mkdirSync(outside);const c=randomUUID();symlinkSync(outside,join(dir,'profiles',c),'junction');
  await assert.rejects(launcher.open(c,'gemini'),/Unsafe browser/);
  assert.equal(calls.length,3);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('browser endpoints authenticate and bind launch to explicit account/job, never mark submitted or switch accounts',async()=>{
 const db=openDatabase(':memory:'),w=workspace(createWorkspaceStore(db)),calls:string[]=[];
 const app=createApp(w,{port:4317,dist:'dist',browser:{async status(){return {available:true,browser:'Chrome'};},async open(id,surface){calls.push(id+':'+surface);return {browser:'Chrome',opened:true};}}});
 const host='127.0.0.1:4317',origin='http://'+host;
 try{
 const a=String(w.createAccount('First','gemini').id),b=String(w.createAccount('Second','flow').id);
 const p=String(w.createProject('P','').id),c=String(w.createChat(p,'C').id);
 const d=w.saveDraft(c,{text:'demo',settings:{operation:'video'},version:0});
 const jid=String(w.prepareJob(c,{accountId:a,draftVersion:Number(d.version),idempotencyKey:randomUUID()}).job.id);
 const token=(await app.inject({url:'/api/v1/session',headers:{host}})).json().data.token;
 const headers={host,origin,'x-shadowbridge-session':token};
 const open=(url:string,body:object={},h=headers)=>app.inject({method:'POST',url,headers:h,payload:body});
 assert.equal((await open('/api/v1/accounts/'+a+'/open',{}, {...headers,origin:'https://evil.example'})).statusCode,403);
 assert.equal((await open('/api/v1/accounts/'+a+'/open',{url:'https://evil.example'})).statusCode,400);
 assert.equal((await open('/api/v1/accounts/'+b+'/open')).statusCode,200);
 assert.equal((await open('/api/v1/jobs/'+jid+'/open-browser')).statusCode,200);
 assert.deepEqual(calls,[b+':flow',a+':gemini']);assert.equal(w.getJob(jid).job.state,'prepared');
 w.observeQuota(a,{status:'exhausted'});
 assert.equal((await open('/api/v1/jobs/'+jid+'/open-browser')).statusCode,429);
 w.editAccount(a,{disabled:true});assert.equal((await open('/api/v1/accounts/'+a+'/open')).statusCode,422);
 w.editAccount(a,{disabled:false});w.observeQuota(a,{status:'available'});w.actOnJob(jid,'resume');
 const chat=w.chats(p).find(item=>item.id===c)!;w.editChat(c,{archived:true,version:Number(chat.version)});
 assert.equal((await open('/api/v1/jobs/'+jid+'/open-browser')).statusCode,422);
 assert.equal(calls.length,2);
 }finally{await app.close();db.close();}
});
