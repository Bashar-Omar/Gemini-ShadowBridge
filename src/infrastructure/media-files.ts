import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,lstat,open,readdir,unlink,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {inspectContainer} from './media-inspection.ts';
import {DomainError} from '../domain/rules.ts';
import {identifyMedia,kind,limits,safeFilename} from '../domain/media.ts';
import type {MediaBlob} from '../domain/media.ts';
import type {WorkspaceStore} from '../application/ports.ts';
const missing=(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code==='ENOENT';
async function statOrNull(path:string){try{return await lstat(path);}catch(e){if(missing(e))return null;throw e;}}
async function requireDirectory(path:string){await mkdir(path,{recursive:true,mode:0o700});const s=await lstat(path);if(!s.isDirectory()||s.isSymbolicLink())throw new Error('Unsafe media directory.');}
export async function createMediaFiles(root:string,store:WorkspaceStore,caps=limits){
 await requireDirectory(root);
 const staging=join(root,'staging'),blobs=join(root,'blobs');
 await requireDirectory(staging);await requireDirectory(blobs);
 const pathFor=(sha:string)=>{if(!/^[a-f0-9]{64}$/.test(sha))throw new DomainError('INVALID_HASH','Invalid asset hash.');return join(blobs,sha);};
 // Only files with app-owned naming conventions are eligible for cleanup, while instance lock is held.
 for(const e of await readdir(staging,{withFileTypes:true}))if(e.isFile()&&/^[a-f0-9-]{36}\.part$/.test(e.name))await unlink(join(staging,e.name));
 const referenced=new Set(store.assetHashes());
 for(const e of await readdir(blobs,{withFileTypes:true}))if(e.isFile()&&/^[a-f0-9]{64}$/.test(e.name)&&!referenced.has(e.name))await unlink(join(blobs,e.name));
 let busy=false;
 async function checkBlob(blob:MediaBlob){
  const path=pathFor(blob.sha256),s=await statOrNull(path);
  if(!s||!s.isFile()||s.isSymbolicLink()||s.size!==blob.bytes)throw new DomainError('MISSING_MEDIA','Media file missing or changed. Restore from backup.',409);
  return path;
 }
 async function verifyBlob(blob:MediaBlob){
  const path=await checkBlob(blob),hash=createHash('sha256');
  for await(const chunk of createReadStream(path))hash.update(chunk);
  if(hash.digest('hex')!==blob.sha256)throw new DomainError('STORAGE_CONFLICT','Stored media hash mismatch.',409);
  return path;
 }
 return {
  async import(projectId:string,filename:string,stream:AsyncIterable<Uint8Array>,jobId?:string,source:'manual'|'api'='manual',confirmedIdentity?:true){
   store.validateImport(projectId,jobId,source,confirmedIdentity);
   if(busy)throw new DomainError('IMPORT_BUSY','Another import is active. Try again after it finishes.',409);
   busy=true;const temp=join(staging,randomUUID()+'.part');let published:string|undefined;let sha:string|undefined;
   try{
    const fd=await open(temp,'wx',0o600);let size=0;const hash=createHash('sha256');let head=Buffer.alloc(0),tail=Buffer.alloc(0);
    try{
     for await(const raw of stream){
      const chunk=Buffer.from(raw);size+=chunk.length;
      if(size>caps.video)throw new DomainError('FILE_TOO_LARGE','File exceeds the local video limit.',413);
      hash.update(chunk);
      if(head.length<4096)head=Buffer.concat([head,chunk.subarray(0,4096-head.length)]);
      tail=Buffer.concat([tail,chunk.subarray(-16)]).subarray(-16);
      await fd.writeFile(chunk);
     }
     if(!size)throw new DomainError('INVALID_MEDIA','Empty file.');
     await fd.sync();
    }finally{await fd.close();}
    const mime=identifyMedia(head,tail,size);
    if(kind(mime)==='image'&&size>caps.image)throw new DomainError('FILE_TOO_LARGE','Image exceeds the local image limit.',413);
    await inspectContainer(temp,mime,size);
    sha=hash.digest('hex');const blob={sha256:sha,bytes:size,mime};
    const known=store.getBlob(sha);
    if(known&&(known.bytes!==blob.bytes||known.mime!==blob.mime))throw new DomainError('STORAGE_CONFLICT','Stored blob metadata mismatch.',409);
    if(known){await verifyBlob(blob);}
    else{
     if(store.storageBytes()+size>caps.total)throw new DomainError('STORAGE_LIMIT','Local media quota would be exceeded.',413);
     const dest=pathFor(sha);if(await statOrNull(dest))throw new DomainError('STORAGE_CONFLICT','Unexpected media path. Restart to reconcile.',409);
     await rename(temp,dest);published=dest;
    }
    return store.commitAsset(projectId,blob,safeFilename(filename,mime),jobId,source,confirmedIdentity);
   }finally{
    try{if(published&&sha&&!store.getBlob(sha))await unlink(published);await unlink(temp).catch(e=>{if(!missing(e))throw e;});}finally{busy=false;}
   }
  },
  async open(projectId:string,id:string){
   const asset=store.getAsset(projectId,id);const path=await checkBlob(asset);return {asset,path};
  },
  verifyBlob
 };
}
