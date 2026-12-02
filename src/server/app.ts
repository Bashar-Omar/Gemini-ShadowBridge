import Fastify from 'fastify';
import type {FastifyRequest} from 'fastify';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {workspace} from '../application/workspace.ts';
import {DomainError} from '../domain/rules.ts';
import * as s from '../shared/schemas.ts';
import {ZodError} from 'zod';
import {z} from 'zod';
import {browserSession} from '../application/browser-session.ts';
import type {BrowserLauncher} from '../application/browser-session.ts';
import {directModels} from '../domain/omni.ts';
import {executeOmni} from '../application/execute-omni.ts';
import {mediaRoutes} from './media-routes.ts';
import type {createMediaFiles} from '../infrastructure/media-files.ts';
export function createApp(service:ReturnType<typeof workspace>,options:{port:number;dist:string;media?:Awaited<ReturnType<typeof createMediaFiles>>;omni?:ReturnType<typeof executeOmni>;browser?:BrowserLauncher;shutdown?:()=>Promise<void>}){
 const app=Fastify({logger:false,bodyLimit:128*1024,requestTimeout:300000,trustProxy:false});
 const host='127.0.0.1:'+options.port,origin='http://'+host;
 const token=randomBytes(32).toString('hex');
 let omni=options.omni;let apiActive=false;let closing=false;
 app.addHook('onRequest',async(req,reply)=>{
  reply.header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff').header('Referrer-Policy','no-referrer').header('X-Frame-Options','DENY').header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if(closing)throw new DomainError('SHUTTING_DOWN','The local workspace is shutting down.',503);
  // Only the public app shell may be opened by a cross-site top-level navigation.
  const shellNavigation=req.method==='GET'&&req.url.split('?')[0]==='/'&&req.headers['sec-fetch-mode']==='navigate'&&req.headers['sec-fetch-dest']==='document'&&!req.headers.origin;
  if(req.headers.host!==host||(!shellNavigation&&req.headers['sec-fetch-site']==='cross-site')||(req.headers.origin&&req.headers.origin!==origin))throw new DomainError('FORBIDDEN','Local origin required.',403);
  if(req.url.startsWith('/api/v1/')&&req.url!=='/api/v1/health'&&req.url!=='/api/v1/session'){
   const mediaRead=(req.method==='GET'||req.method==='HEAD')&&req.url.startsWith('/api/v1/media/');
   const cookie=mediaRead&&req.headers['sec-fetch-site']==='same-origin'?req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('sb_media='))?.slice(9):undefined;
   const supplied=req.headers['x-shadowbridge-session']??cookie;
   if(typeof supplied!=='string'||!/^[0-9a-f]{64}$/.test(supplied)||!timingSafeEqual(Buffer.from(supplied),Buffer.from(token)))throw new DomainError('UNAUTHORIZED','Local session required.',401);
   if(req.method!=='GET'&&req.method!=='HEAD'&&req.headers.origin!==origin)throw new DomainError('FORBIDDEN','Same-origin mutation required.',403);
  }
 });
 app.setErrorHandler((e,req,reply)=>{
 const domain=e instanceof DomainError,validation=e instanceof ZodError;
 const status=domain?e.status:validation?400:(typeof e==='object'&&e!==null&&'statusCode' in e&&typeof e.statusCode==='number'&&e.statusCode>=400&&e.statusCode<500?e.statusCode:500);
 return reply.code(status).send({error:{code:domain?e.code:validation?'VALIDATION_ERROR':status===500?'INTERNAL_ERROR':'REQUEST_ERROR',message:domain?e.message:validation?'Invalid request data.':status===500?'Local operation failed.':'Request rejected.',requestId:req.id,retryable:false}});
 });
 const p='/api/v1',wrap=(data:unknown)=>({data}),id=(req:FastifyRequest)=>s.id.parse((req.params as {id?:string}).id);
 const browser=options.browser?browserSession(service,options.browser):undefined;
 app.get(p+'/browser',async()=>wrap(browser?await browser.status():{available:false,browser:null}));
 app.post(p+'/accounts/:id/open',async r=>{
  z.object({}).strict().parse(r.body);
  if(!browser)throw new DomainError('BROWSER_UNAVAILABLE','Open Google manually in your browser.',503);
  return wrap(await browser.openAccount(id(r)));
 });
 app.post(p+'/jobs/:id/open-browser',async r=>{
  z.object({}).strict().parse(r.body);
  if(!browser)throw new DomainError('BROWSER_UNAVAILABLE','Open Google manually in your browser.',503);
  return wrap(await browser.openRequest(id(r)));
 });
 app.get(p+'/developer-api',()=>wrap({configured:!!omni,model:directModels.video,models:directModels,billing:'separate'}));
 app.post(p+'/developer-api/check-models',async r=>{
  z.object({}).strict().parse(r.body);
  if(!omni)throw new DomainError('API_NOT_CONFIGURED','Configure the Developer API first.',503);
  if(apiActive)throw new DomainError('API_BUSY','One API request at a time.',409);
  apiActive=true;try{return wrap(await omni.checkModels());}finally{apiActive=false;}
 });
 app.put(p+'/developer-api/key',r=>{
  if(apiActive)throw new DomainError('API_BUSY','Wait for the current request before changing the connection.',409);
  if(!options.media)throw new DomainError('API_NOT_CONFIGURED','Media storage unavailable.',503);
  const x=z.object({key:z.string().trim().min(20).max(256).regex(/^[A-Za-z0-9_-]+$/)}).strict().parse(r.body);
  omni=executeOmni(service,options.media,x.key);
  return wrap({configured:true,verified:false});
 });
 app.delete(p+'/developer-api/key',()=>{
  if(apiActive)throw new DomainError('API_BUSY','Wait for the current request before disconnecting.',409);
  omni=undefined;return wrap({configured:false});
 });
 app.post(p+'/chats/:id/api-jobs',r=>{
  if(!omni)throw new DomainError('API_NOT_CONFIGURED','Open Settings and configure a Developer API connection first.',503);
  const x=z.object({draftVersion:z.number().int().nonnegative(),idempotencyKey:s.id,reuseActive:z.literal(true).optional()}).strict().parse(r.body);
  return wrap(service.prepareApiJob(id(r),x));
 });
 app.post(p+'/jobs/:id/api-execute',async r=>{
  if(!omni)throw new DomainError('API_NOT_CONFIGURED','Open Settings and configure a Developer API connection first.',503);
  const x=z.discriminatedUnion('action',[z.object({action:z.literal('start'),acceptBilling:z.literal(true)}).strict(),z.object({action:z.literal('check')}).strict()]).parse(r.body);
  if(apiActive)throw new DomainError('API_BUSY','One API request at a time.',409);
  apiActive=true;try{return wrap(await omni.execute(id(r),x.action));}finally{apiActive=false;}
 });
 app.get(p+'/health',()=>wrap({status:'ok',application:'gemini-shadowbridge',launcherProtocol:1}));
 app.get(p+'/runtime',()=>wrap({mode:'local',shutdownAvailable:!!options.shutdown}));
 app.post(p+'/runtime/shutdown',async(r,reply)=>{
  z.object({confirm:z.literal(true)}).strict().parse(r.body);
  if(!options.shutdown)throw new DomainError('SHUTDOWN_UNAVAILABLE','This runtime cannot be shut down from the workspace.',503);
  if(apiActive)throw new DomainError('API_BUSY','Wait for the current generation or check to finish.',409);
  closing=true;
  // Drain existing requests after the acknowledgement has been transmitted.
  reply.raw.once('finish',()=>{void options.shutdown!().catch(()=>{process.exitCode=1;});});
  return wrap({status:'shutdown_requested'});
 });
 app.get(p+'/session',(_r,reply)=>{reply.header('Set-Cookie','sb_media='+token+'; HttpOnly; SameSite=Strict; Path=/api/v1/media/');return wrap({token});});
 if(options.media)mediaRoutes(app,service,options.media);
 app.get(p+'/projects',()=>wrap(service.projects()));
 app.post(p+'/projects',r=>{const x=s.projectCreate.parse(r.body);return wrap(service.createProject(x.name,x.instructions));});
 app.patch(p+'/projects/:id',r=>wrap(service.editProject(id(r),s.projectEdit.parse(r.body))));
 app.get(p+'/projects/:id/instructions',r=>wrap(service.instructions(id(r))));
 app.put(p+'/projects/:id/instructions',r=>{const x=s.instructionEdit.parse(r.body);return wrap(service.saveInstructions(id(r),x.content,x.version));});
 app.get(p+'/projects/:id/chats',r=>wrap(service.chats(id(r))));
 app.post(p+'/projects/:id/chats',r=>wrap(service.createChat(id(r),s.chatCreate.parse(r.body).title)));
 app.patch(p+'/chats/:id',r=>wrap(service.editChat(id(r),s.chatEdit.parse(r.body))));
 app.get(p+'/chats/:id/thread',r=>wrap(service.thread(id(r))));
 app.get(p+'/chats/:id/messages',r=>wrap(service.olderMessages(id(r),s.olderMessages.parse(r.query).before)));
 app.get(p+'/chats/:id/continuity',r=>wrap(service.continuity(id(r))));
 app.put(p+'/chats/:id/draft',r=>wrap(service.saveDraft(id(r),s.draftEdit.parse(r.body))));
 app.post(p+'/chats/:id/messages',r=>{const x=s.messageCreate.parse(r.body);return wrap(service.appendMessage(id(r),x.role,x.content));});
 app.get(p+'/accounts',()=>wrap(service.accounts()));
 app.post(p+'/accounts',r=>{const x=s.accountCreate.parse(r.body);return wrap(service.createAccount(x.displayName,x.surface,x.profileLabel));});
 app.patch(p+'/accounts/:id',r=>wrap(service.editAccount(id(r),s.accountEdit.parse(r.body))));
 app.post(p+'/accounts/:id/quota-observations',r=>wrap(service.observeQuota(id(r),s.quotaCreate.parse(r.body))));
 app.post(p+'/chats/:id/prepare',r=>wrap(service.prepare(id(r),s.prepare.parse(r.body).accountId)));
 app.get(p+'/chats/:id/jobs',r=>wrap(service.listJobs(id(r))));
 app.post(p+'/chats/:id/jobs',r=>wrap(service.prepareJob(id(r),s.jobCreate.parse(r.body))));
 app.get(p+'/jobs/:id',r=>wrap(service.getJob(id(r))));
 app.post(p+'/jobs/:id/actions',r=>{const x=s.jobAction.parse(r.body);return wrap(service.actOnJob(id(r),x.action,'content' in x?x.content:undefined,x.action==='import_text'?x.confirmedIdentity:undefined));});
 app.get('/',async(_r,reply)=>reply.type('text/html; charset=utf-8').send(await readFile(join(options.dist,'index.html'))));
 app.get('/assets/:filename',async(r,reply)=>{
 const filename=(r.params as {filename:string}).filename;
 if(!/^[a-zA-Z0-9_.-]+\.(js|css)$/.test(filename)||filename.startsWith('.'))throw new DomainError('NOT_FOUND','Not found.',404);
 try{return reply.type(filename.endsWith('.js')?'text/javascript':'text/css').send(await readFile(join(options.dist,'assets',filename)));}catch{throw new DomainError('NOT_FOUND','Not found.',404);}
 });
 return app;
}
