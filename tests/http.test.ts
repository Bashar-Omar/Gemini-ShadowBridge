import test from 'node:test';import assert from 'node:assert/strict';import {openDatabase} from '../src/infrastructure/database.ts';import {workspace} from '../src/application/workspace.ts';import {createWorkspaceStore} from '../src/infrastructure/workspace-store.ts';import {createApp} from '../src/server/app.ts';
test('loopback host, local session, origin and validation gates',async()=>{const db=openDatabase(':memory:');const app=createApp(workspace(createWorkspaceStore(db)),{port:4317,dist:'dist'});const host='127.0.0.1:4317',origin='http://'+host;try{assert.equal((await app.inject({url:'/api/v1/session',headers:{host:'evil.example'}})).statusCode,403);assert.equal((await app.inject({url:'/api/v1/projects',headers:{host}})).statusCode,401);const r=await app.inject({url:'/api/v1/session',headers:{host}});const token=r.json().data.token;const headers={host,'x-shadowbridge-session':token};assert.equal((await app.inject({url:'/api/v1/projects',headers:{host,'x-shadowbridge-session':'z'.repeat(64)}})).statusCode,401);assert.equal((await app.inject({method:'POST',url:'/api/v1/projects',headers:{...headers,origin:'https://evil.example'},payload:{name:'Bad'}})).statusCode,403);assert.equal((await app.inject({method:'POST',url:'/api/v1/projects',headers,payload:{name:'Bad'}})).statusCode,403);assert.equal((await app.inject({method:'POST',url:'/api/v1/projects',headers:{...headers,origin},payload:{name:''}})).statusCode,400);assert.equal((await app.inject({method:'POST',url:'/api/v1/projects',headers:{...headers,origin},payload:{name:'Synthetic'}})).statusCode,200);assert.equal((await app.inject({url:'/api/v1/projects',headers})).json().data.length,1);}finally{await app.close();db.close();}});

test('continuity and message history require local session and validate cursors; no provider dispatch',async()=>{
 const db=openDatabase(':memory:');const w=workspace(createWorkspaceStore(db)),app=createApp(w,{port:4317,dist:'dist'});
 const p=w.createProject('Context','Keep label'),c=w.createChat(String(p.id),'Scene'),id=String(c.id),host='127.0.0.1:4317';
 const path='/api/v1/chats/'+id;
 try{
  w.appendMessage(id,'user','Earlier scene');
  assert.equal((await app.inject({url:path+'/continuity',headers:{host}})).statusCode,401);
  const token=(await app.inject({url:'/api/v1/session',headers:{host}})).json().data.token,headers={host,'x-shadowbridge-session':token};
  const r=await app.inject({url:path+'/continuity',headers});assert.equal(r.statusCode,200,r.body);
  assert.match(r.json().data.content,/Earlier scene/);assert.match(r.json().data.content,/No next task saved yet/);
  assert.equal((await app.inject({url:path+'/messages?before=1',headers})).json().data.messages.length,0);
  for(const q of ['','?before=0','?before=1.5','?before=2&extra=1'])assert.equal((await app.inject({url:path+'/messages'+q,headers})).statusCode,400);
  assert.equal(w.accounts().length,0);assert.equal(w.listJobs(id).length,0);assert.equal(w.thread(id).draft.version,0);
  assert.equal((await app.inject({url:path+'/continuity',headers:{...headers,origin:'https://evil.example'}})).statusCode,403);
 }finally{await app.close();db.close();}
});
