import test from 'node:test';import assert from 'node:assert/strict';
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
