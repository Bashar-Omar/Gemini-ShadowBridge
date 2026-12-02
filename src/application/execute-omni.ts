import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {DomainError} from '../domain/rules.ts';
import {omniModel,omniSettings,referenceBudget} from '../domain/omni.ts';
import type {ReferenceSnapshot} from '../domain/media.ts';
import type {WorkspaceStore} from './ports.ts';
import type {createMediaFiles} from '../infrastructure/media-files.ts';
import {omniProvider,ProviderHttpError} from '../infrastructure/omni-provider.ts';
import type {ProviderReply} from '../infrastructure/omni-provider.ts';
export function executeOmni(store:WorkspaceStore,media:Awaited<ReturnType<typeof createMediaFiles>>,key:string,transport:typeof fetch=fetch){
 const provider=omniProvider(key,transport),fingerprint=createHash('sha256').update(key).digest('hex');
 let busy=false;
 async function consume(jobId:string,projectId:string,reply:ProviderReply){
  // Persist ID before attempting result import; read-only reconciliation can recover an interrupted local save.
  store.updateApi(jobId,{status:'pending',interactionId:reply.id});
  if(['failed','cancelled','canceled'].includes(reply.status)){store.updateApi(jobId,{status:'failed',errorCode:'PROVIDER_'+reply.status.toUpperCase()});return;}
  if(reply.status!=='completed'){if(!reply.id&&!store.getJob(jobId).apiRun?.interaction_id)throw new Error('No recoverable interaction ID');return;}
  const output=reply.steps?.filter(s=>s.type==='model_output').flatMap(s=>s.content??[]).find(c=>c.type==='video'&&c.mime_type==='video/mp4'&&typeof c.data==='string');
  if(!output?.data||output.data.length>88*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(output.data))throw new Error('Missing or invalid inline MP4');
  const bytes=Buffer.from(output.data,'base64');
  async function* stream(){yield bytes;}
  await media.import(projectId,'omni-'+jobId+'.mp4',stream(),jobId,'api');
 }
 async function execute(jobId:string,action:'start'|'check'){
  if(busy)throw new DomainError('API_BUSY','One API request at a time.',409);
  busy=true;
  try{
   const {detail,projectId,fingerprint:previous}=store.apiRunInternal(jobId),run=detail.apiRun;
   if(!run)throw new DomainError('API_WORKFLOW','Not an API job.');
   if(action==='check'){
    if(!run.interaction_id||!['pending','unknown'].includes(run.status))throw new DomainError('NO_INTERACTION','No recoverable active interaction ID.');
    if(previous!==fingerprint)throw new DomainError('API_KEY_CHANGED','Use the original developer API key to recover this interaction.',409);
    try{await consume(jobId,projectId,await provider.get(run.interaction_id));}
    catch{store.updateApi(jobId,{status:'unknown',errorCode:'CHECK_OR_IMPORT_FAILED'});}
   }else{
    if(run.status!=='ready')throw new DomainError('ALREADY_DISPATCHED','Do not resend this request.',409);
    const settings=omniSettings(JSON.parse(String(detail.job.settings_json)));
    const refs=JSON.parse(String(detail.packet.manifest_json)) as ReferenceSnapshot[];
    if(refs.length>6)throw new DomainError('API_REFERENCES','At most six reference images.');
    const parts:object[]=[];let total=0;
    for(const ref of refs){
     const {asset}=await media.open(projectId,ref.id);
     if(asset.sha256!==ref.sha256||!['image/png','image/jpeg'].includes(asset.mime))throw new DomainError('API_REFERENCES','Reference hash or type mismatch.');
     total+=asset.bytes;if(total>referenceBudget)throw new DomainError('API_REFERENCES','Selected PNG/JPEG files must total at most 12 MiB.');
     const path=await media.verifyBlob(asset),bytes=await readFile(path);
     if(createHash('sha256').update(bytes).digest('hex')!==ref.sha256)throw new DomainError('API_REFERENCES','Reference changed on disk.');
     parts.push({type:'image',mime_type:asset.mime,data:bytes.toString('base64')});
    }
    parts.push({type:'text',text:String(detail.packet.content)});
    store.beginApi(jobId,fingerprint);
    try{await consume(jobId,projectId,await provider.create({model:omniModel,input:parts,response_format:settings,store:true}));}
    catch(e){
     const code=e instanceof ProviderHttpError?'HTTP_'+e.status:'OUTCOME_OR_IMPORT_UNKNOWN';
     // Rejections are terminal. A timeout/5xx/invalid reply may have been accepted and billed.
     const rejected=e instanceof ProviderHttpError&&[400,401,403,404,422,429].includes(e.status);
     store.updateApi(jobId,{status:rejected?'failed':'unknown',errorCode:code});
    }
   }
   return store.getJob(jobId);
  }finally{busy=false;}
 }
 return {execute};
}
