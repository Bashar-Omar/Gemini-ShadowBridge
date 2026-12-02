import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,openSync,closeSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {dataDirectory} from '../infrastructure/database.ts';
import {ensureLocal,localUrl} from './service.ts';

const root=fileURLToPath(new URL('../../',import.meta.url));
process.chdir(root);
async function start(){
 if(!existsSync(join(root,'dist','index.html')))throw new Error('Build missing. Run npm ci --ignore-scripts and npm run build once.');
 if(!existsSync(join(root,'node_modules','fastify','package.json')))throw new Error('Dependencies missing. Run npm ci --ignore-scripts once.');
 const dir=join(dataDirectory(),'logs');
 mkdirSync(dir,{recursive:true,mode:0o700});
 const info=lstatSync(dir);if(!info.isDirectory()||info.isSymbolicLink())throw new Error('Launcher log directory must be a real private directory.');
 const log=join(dir,'launch-'+randomUUID()+'.log'),fd=openSync(log,'wx',0o600);
 try{
  const child=spawn(process.execPath,[join(root,'src','server','main.ts')],{cwd:root,detached:true,windowsHide:true,shell:false,stdio:['ignore',fd,fd]});
  await new Promise<void>((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
  child.unref();
 }finally{closeSync(fd);}
 console.log('Private startup log: '+log);
}
try{
 if(Number(process.versions.node.split('.')[0])!==24)throw new Error('Use Node.js 24 LTS.');
 const status=await ensureLocal({start});console.log('ShadowBridge '+status+': '+localUrl);
}catch(e){console.error('Launcher: '+(e instanceof Error?e.message:'Startup failed.'));process.exitCode=1;}
