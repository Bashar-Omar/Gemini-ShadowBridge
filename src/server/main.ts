import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {dataDirectory,lockDirectory,openDatabase} from '../infrastructure/database.ts';
import {createWorkspaceStore} from '../infrastructure/workspace-store.ts';
import {workspace} from '../application/workspace.ts';
import {createMediaFiles} from '../infrastructure/media-files.ts';
import {executeOmni} from '../application/execute-omni.ts';
import {createChromeLauncher} from '../infrastructure/chrome-launcher.ts';
import {createApp} from './app.ts';
const dir=dataDirectory();const unlock=lockDirectory(dir);
let db:ReturnType<typeof openDatabase>|undefined;
let app:ReturnType<typeof createApp>|undefined;
let stopping=false;
async function stop(){if(stopping)return;stopping=true;try{await app?.close();}finally{try{db?.close();}finally{unlock();}}}
try{
 mkdirSync(join(dir,'db'),{recursive:true,mode:0o700});
 db=openDatabase(join(dir,'db','app.sqlite'));
 const service=workspace(createWorkspaceStore(db));service.recoverJobs();
 const media=await createMediaFiles(join(dir,'media'),service);
 const key=process.env.GEMINI_API_KEY?.trim();
 app=createApp(service,{port:4317,dist:resolve('dist'),media,shutdown:stop,browser:createChromeLauncher(join(dir,'browser-profiles')),omni:key?executeOmni(service,media,key):undefined});
 await app.listen({host:'127.0.0.1',port:4317});
 process.once('SIGINT',()=>{void stop();});process.once('SIGTERM',()=>{void stop();});
 console.log('Gemini ShadowBridge: http://127.0.0.1:4317');
}catch(e){await stop();console.error('Startup failed:',e instanceof Error?e.message:'unknown error');process.exitCode=1;}
