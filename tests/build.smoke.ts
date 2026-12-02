import test from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtempSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {localUrl,probeLocal} from '../src/launcher/service.ts';import assert from 'node:assert/strict';
import {openDatabase} from '../src/infrastructure/database.ts';import {createWorkspaceStore} from '../src/infrastructure/workspace-store.ts';import {workspace} from '../src/application/workspace.ts';import {createApp} from '../src/server/app.ts';
test('production build served via Fastify same-origin static routes',async()=>{
 const db=openDatabase(':memory:');const app=createApp(workspace(createWorkspaceStore(db)),{port:4317,dist:'dist'});
 try{
 const host='127.0.0.1:4317';const page=await app.inject({url:'/',headers:{host}});
 const nav={host,'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate','sec-fetch-dest':'document'};
 assert.equal((await app.inject({url:'/?utm_source=chatgpt.com',headers:nav})).statusCode,200);
 assert.equal((await app.inject({url:'/api/v1/session',headers:nav})).statusCode,403);
 assert.equal((await app.inject({url:'/',headers:{...nav,'sec-fetch-mode':'cors'}})).statusCode,403);
 assert.equal((await app.inject({url:'/',headers:{...nav,host:'evil.example'}})).statusCode,403);
 assert.equal(page.statusCode,200);assert.match(page.body,/id="root"/);
 const urls=[...page.body.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m=>m[1]);
 assert.ok(urls.some(x=>x.endsWith('.js')));
 for(const url of urls)assert.equal((await app.inject({url,headers:{host}})).statusCode,200);
 }finally{await app.close();db.close();}
});

test('production launcher starts real local service, reuses it and releases the data lock on explicit shutdown',{timeout:120000},async t=>{
 if(await probeLocal()!=='offline'){t.skip('Local port occupied; do not stop an existing workspace.');return;}
 const dir=mkdtempSync(join(tmpdir(),'sb-launch-')),lock=join(dir,'instance.lock');
 const exec=promisify(execFile),env={...process.env,SHADOWBRIDGE_DATA_DIR:dir,GEMINI_API_KEY:''};
 async function shutdown(){
  if(!existsSync(lock)||await probeLocal()!=='ready')return;
  const response=await fetch(localUrl+'api/v1/session'),token=(await response.json()).data.token;
  const r=await fetch(localUrl+'api/v1/runtime/shutdown',{method:'POST',headers:{'Content-Type':'application/json','Origin':localUrl.slice(0,-1),'x-shadowbridge-session':token},body:JSON.stringify({confirm:true})});
  assert.equal(r.status,200);assert.equal((await r.json()).data.status,'shutdown_requested');
  for(let i=0;i<150&&existsSync(lock);i++)await delay(100);
  assert.equal(existsSync(lock),false,'Graceful shutdown must release the lock');
 }
 try{
  const start=await exec(process.execPath,['src/launcher/main.ts'],{env,timeout:90000});
  assert.match(start.stdout,/ShadowBridge started:/);assert.equal(await probeLocal(),'ready');assert.ok(existsSync(lock));
  assert.ok(existsSync(join(dir,'db','app.sqlite')));
  const again=await exec(process.execPath,['src/launcher/main.ts'],{env,timeout:15000});
  assert.match(again.stdout,/ShadowBridge already_running:/);assert.ok(existsSync(lock));
  const foreign=await fetch(localUrl+'api/v1/session',{headers:{Origin:'https://untrusted.example'}});assert.equal(foreign.status,403);
  await shutdown();
 }finally{
  try{await shutdown();}finally{if(!existsSync(lock))rmSync(dir,{recursive:true,force:true});}
 }
});
