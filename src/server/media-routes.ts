import type {FastifyInstance,FastifyRequest} from 'fastify';
import {createReadStream} from 'node:fs';
import type {createMediaFiles} from '../infrastructure/media-files.ts';
import type {WorkspaceStore} from '../application/ports.ts';
import {byteRange,limits} from '../domain/media.ts';
import {DomainError} from '../domain/rules.ts';
import * as s from '../shared/schemas.ts';
export function mediaRoutes(app:FastifyInstance,store:WorkspaceStore,files:Awaited<ReturnType<typeof createMediaFiles>>){
 const ids=(r:FastifyRequest)=>{const p=r.params as {id:string;assetId?:string};return {projectId:s.id.parse(p.id),assetId:p.assetId?s.id.parse(p.assetId):''};};
 const base='/api/v1/projects/:id/assets';
 app.addContentTypeParser('application/octet-stream',function(_r,payload,done){done(null,payload);});
 app.get(base,r=>({data:store.listAssets(ids(r).projectId,s.assetList.parse(r.query).before)}));
 app.get(base+'/:assetId',r=>{const {projectId,assetId}=ids(r);return {data:store.getAsset(projectId,assetId)};});
 app.patch(base+'/:assetId',r=>{const {projectId,assetId}=ids(r);return {data:store.reviewAsset(projectId,assetId,s.assetReview.parse(r.body))};});
 app.post(base,{bodyLimit:limits.video},async r=>{
  const q=s.assetUpload.parse(r.query);
  if(r.headers['content-type']!=='application/octet-stream')throw new DomainError('INVALID_MEDIA','Upload raw file bytes.',415);
  if(r.headers['content-encoding']&&r.headers['content-encoding']!=='identity')throw new DomainError('INVALID_MEDIA','Encoded upload bodies are not supported.',415);
  if(Number(r.headers['content-length'])>limits.video)throw new DomainError('FILE_TOO_LARGE','File exceeds the local limit.',413);
  return {data:await files.import(ids(r).projectId,q.filename,r.body as AsyncIterable<Uint8Array>,q.jobId,'manual',q.confirmedIdentity==='true'?true:undefined)};
 });
 app.get('/api/v1/media/:id/:assetId',async(r,reply)=>{
  const {projectId,assetId}=ids(r),{asset,path}=await files.open(projectId,assetId);
  reply.header('Accept-Ranges','bytes').header('Cross-Origin-Resource-Policy','same-origin').type(asset.mime);
  const download=(r.query as {download?:string}).download==='1';
  reply.header('Content-Disposition',(download?'attachment':'inline')+'; filename="'+asset.filename+'"');
  let range;
  try{range=byteRange(r.headers.range,asset.bytes);}catch(e){reply.header('Content-Range','bytes */'+asset.bytes).type('application/json');throw e;}
  if(range)reply.code(206).header('Content-Range','bytes '+range.start+'-'+range.end+'/'+asset.bytes).header('Content-Length',String(range.end-range.start+1));
  else reply.header('Content-Length',String(asset.bytes));
  return reply.send(createReadStream(path,range??{}));
 });
}
