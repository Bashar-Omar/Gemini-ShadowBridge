import {open} from 'node:fs/promises';
import {DomainError} from '../domain/rules.ts';
import type {MediaMime} from '../domain/media.ts';
const invalid=()=>new DomainError('INVALID_MEDIA','Incomplete or malformed media container.');
// Bounded container structure checks, not a full decoder or codec guarantee.
export async function inspectContainer(path:string,mime:MediaMime,size:number){
 if(mime!=='video/mp4'&&mime!=='image/png')return;
 const fd=await open(path,'r');
 try{
  async function read(at:number,count:number){const b=Buffer.alloc(count);if((await fd.read(b,0,count,at)).bytesRead!==count)throw invalid();return b;}
  if(mime==='image/png'){
   let offset=8,seenData=false,seenEnd=false,items=0;
   while(offset+12<=size&&++items<=100000){
    const header=await read(offset,8),length=header.readUInt32BE(0),type=header.toString('ascii',4,8);
    if(!/^[A-Za-z]{4}$/.test(type)||length>size-offset-12)throw invalid();
    if(offset===8&&(type!=='IHDR'||length!==13))throw invalid();
    if(type==='IDAT'&&length>0)seenData=true;
    offset+=12+length;
    if(type==='IEND'){if(length!==0||offset!==size)throw invalid();seenEnd=true;break;}
   }
   if(!seenData||!seenEnd)throw invalid();
  }else{
   let offset=0,seenMoov=false,seenData=false,items=0;
   while(offset+8<=size&&++items<=100000){
    const header=await read(offset,8);let length=header.readUInt32BE(0);const type=header.toString('ascii',4,8);let headerSize=8;
    if(length===1){const extended=await read(offset+8,8),n=extended.readBigUInt64BE(0);if(n>BigInt(Number.MAX_SAFE_INTEGER))throw invalid();length=Number(n);headerSize=16;}
    else if(length===0)length=size-offset;
    if(length<headerSize||length>size-offset)throw invalid();
    if(offset===0&&type!=='ftyp')throw invalid();
    if(type==='moov'&&length>headerSize+8)seenMoov=true;
    if(type==='mdat'&&length>headerSize)seenData=true;
    offset+=length;
   }
   if(offset!==size||!seenMoov||!seenData)throw invalid();
  }
 }finally{await fd.close();}
}
