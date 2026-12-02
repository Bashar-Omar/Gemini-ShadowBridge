import {spawn} from 'node:child_process';
import {lstat,mkdir,realpath,stat} from 'node:fs/promises';
import {join,isAbsolute,resolve,relative} from 'node:path';
import {DomainError,officialUrl} from '../domain/rules.ts';
import type {Surface} from '../domain/rules.ts';
import type {BrowserLauncher} from '../application/browser-session.ts';
type Candidate={name:string;path:string};
type Runner=(executable:string,args:string[],env:NodeJS.ProcessEnv)=>Promise<void>;
export function browserCandidates(platform:NodeJS.Platform,env:NodeJS.ProcessEnv):Candidate[]{
 const result:Candidate[]=[];
 if(platform==='win32'){
  for(const root of [env.ProgramFiles,env['ProgramFiles(x86)'],env.LOCALAPPDATA]){
   if(root&&isAbsolute(root))result.push({name:'Chrome',path:join(root,'Google','Chrome','Application','chrome.exe')});
  }
 }else if(platform==='linux'){
  result.push({name:'Chrome',path:'/usr/bin/google-chrome'},{name:'Chromium',path:'/usr/bin/chromium'},{name:'Chromium',path:'/usr/bin/chromium-browser'});
 }else if(platform==='darwin')result.push({name:'Chrome',path:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 return result;
}
export function browserEnvironment(env:NodeJS.ProcessEnv){
 // Only common OS/desktop variables. Never inherit provider keys or arbitrary browser flags.
 const allowed=new Set(['path','systemroot','windir','systemdrive','comspec','pathext','temp','tmp','tmpdir','userprofile','localappdata','appdata','programfiles','programfiles(x86)','programdata','home','username','user','logname','lang','lc_all','display','wayland_display','xdg_runtime_dir','xdg_config_home','xdg_data_home','xdg_current_desktop','dbus_session_bus_address','xauthority','shell']);
 return Object.fromEntries(Object.entries(env).filter(([k,v])=>v!==undefined&&allowed.has(k.toLowerCase())));
}
async function runBrowser(executable:string,args:string[],env:NodeJS.ProcessEnv){
 await new Promise<void>((resolve,reject)=>{
  const child=spawn(executable,args,{env,shell:false,detached:true,stdio:'ignore',windowsHide:false});
  child.once('error',()=>reject(new DomainError('BROWSER_LAUNCH_FAILED','Could not start Chrome. Open your browser manually.',503)));
  child.once('spawn',()=>{child.unref();resolve();});
 });
}
async function safeDirectory(path:string){
 await mkdir(path,{recursive:true,mode:0o700});
 const info=await lstat(path);
 if(!info.isDirectory()||info.isSymbolicLink())throw new DomainError('BROWSER_PROFILE_PATH','Unsafe browser profile directory.',409);
}
export function createChromeLauncher(root:string,candidates=browserCandidates(process.platform,process.env),runner:Runner=runBrowser):BrowserLauncher{
 async function detect(){
  for(const candidate of candidates){
   if(!isAbsolute(candidate.path))continue;
   try{if((await stat(candidate.path)).isFile())return candidate;}catch{/* Try the next known location. */}
  }
  return null;
 }
 return {
  async status(){const found=await detect();return {available:!!found,browser:found?.name??null};},
  async open(accountId:string,surface:Surface){
   if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(accountId))throw new DomainError('INVALID_ACCOUNT','Invalid account identifier.');
   if(surface!=='gemini'&&surface!=='flow')throw new DomainError('INVALID_SURFACE','Unsupported Google app.');
   const found=await detect();
   if(!found)throw new DomainError('BROWSER_UNAVAILABLE','Chrome was not found. Install Chrome or use your normal browser.',503);
   await safeDirectory(root);
   const actualRoot=await realpath(root);
   const profile=join(actualRoot,accountId.toLowerCase());
   await safeDirectory(profile);
   if(relative(actualRoot,await realpath(profile))!==accountId.toLowerCase())throw new DomainError('BROWSER_PROFILE_PATH','Unsafe browser profile directory.',409);
   // Normal visible Chrome window, no automation/debugging flags, no cookie or profile inspection.
   await runner(found.path,['--user-data-dir='+resolve(profile),'--new-window',officialUrl(surface)],browserEnvironment(process.env));
   return {browser:found.name,opened:true};
  }
 };
}
