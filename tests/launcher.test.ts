import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureLocal,probeLocal,localUrl} from '../src/launcher/service.ts';
test('launcher reuses the running local service, rejects an incompatible listener, and bounds startup checks',async()=>{
 let starts=0;const start=async()=>{starts++;},wait=async()=>{};
 assert.equal(await ensureLocal({probe:async()=>'ready',start,wait}), 'already_running');assert.equal(starts,0);
 await assert.rejects(ensureLocal({probe:async()=>'incompatible',start,wait}),/occupied/);assert.equal(starts,0);
 let probes=0;assert.equal(await ensureLocal({probe:async()=>++probes===3?'ready':'offline',start,wait,attempts:3}),'started');assert.equal(starts,1);
 await assert.rejects(ensureLocal({probe:async()=>'offline',start,wait,attempts:2}),/did not become ready/);assert.equal(starts,2);
});
test('launcher probe accepts only exact service identity and does not follow redirects',async()=>{
 assert.equal(await probeLocal(async(url,init)=>{assert.equal(url,localUrl+'api/v1/health');assert.equal(init?.redirect,'error');return Response.json({data:{status:'ok',application:'gemini-shadowbridge',launcherProtocol:1}});}), 'ready');
 assert.equal(await probeLocal(async()=>Response.json({data:{status:'ok'}})),'incompatible');
 assert.equal(await probeLocal(async()=>new Response('x'.repeat(5000))),'incompatible');
 assert.equal(await probeLocal(async()=>{throw new Error('connection refused');}),'offline');
});
