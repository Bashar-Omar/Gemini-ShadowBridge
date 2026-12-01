import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {dataDirectory,lockDirectory,openDatabase} from '../infrastructure/database.ts';
import {workspace} from '../application/workspace.ts';
import {createApp} from './app.ts';
const dir=dataDirectory();const unlock=lockDirectory(dir);
try{
 mkdirSync(join(dir,'db'),{recursive:true,mode:0o700});
 const db=openDatabase(join(dir,'db','app.sqlite'));
 const app=createApp(workspace(db),{port:4317,dist:resolve('dist')});
 app.addHook('onClose',async()=>{db.close();});
 let stopping=false;
 async function stop(){if(stopping)return;stopping=true;try{await app.close();}finally{unlock();}}
 process.once('SIGINT',()=>{void stop();});process.once('SIGTERM',()=>{void stop();});
 await app.listen({host:'127.0.0.1',port:4317});
 console.log('Gemini ShadowBridge: http://127.0.0.1:4317');
}catch(e){unlock();console.error('Startup failed:',e instanceof Error?e.message:'unknown error');process.exitCode=1;}
