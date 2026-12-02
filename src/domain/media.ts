import {DomainError} from './rules.ts';
export type MediaMime='image/png'|'image/jpeg'|'image/webp'|'video/mp4'|'video/webm';
export type MediaBlob={sha256:string;bytes:number;mime:MediaMime};
export type AssetRecord=MediaBlob&{id:string;project_id:string;filename:string;role:'reference'|'output';job_id:string|null;account_id:string|null;review:'unreviewed'|'approved'|'rejected';note:string;archived_at:string|null;created_at:string};
export type ReferenceSnapshot=Pick<AssetRecord,'id'|'filename'|'sha256'|'mime'|'review'|'note'>;
export const MiB=1024*1024;
export const limits={image:25*MiB,video:250*MiB,total:10*1024*MiB};
export const kind=(mime:MediaMime)=>mime.startsWith('image/')?'image':'video';
export const extension=(mime:MediaMime)=>({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','video/mp4':'mp4','video/webm':'webm'})[mime];
export function safeFilename(name:string,mime:MediaMime){
 const basename=name.split(/[\\/]/).pop()??'';
 const stem=basename.replace(/\.[^.]*$/,'').replace(/[^a-zA-Z0-9 _-]/g,'_').trim().slice(0,100)||'media';
 return stem+'.'+extension(mime);
}
export function identifyMedia(head:Buffer,tail:Buffer,size:number):MediaMime{
 const ascii=(offset:number,count:number)=>head.toString('ascii',offset,offset+count);
 if(size>=45&&head.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))&&head.readUInt32BE(8)===13&&ascii(12,4)==='IHDR'&&head.readUInt32BE(16)>0&&head.readUInt32BE(20)>0&&tail.subarray(-12).equals(Buffer.from('0000000049454e44ae426082','hex')))return 'image/png';
 if(size>=20&&head[0]===255&&head[1]===216&&head[2]===255&&tail.subarray(-2).equals(Buffer.from([255,217])))return 'image/jpeg';
 if(size>=20&&ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP'&&head.readUInt32LE(4)+8===size&&['VP8 ','VP8L','VP8X'].includes(ascii(12,4)))return 'image/webp';
 if(size>=32&&ascii(4,4)==='ftyp'&&head.readUInt32BE(0)>=16&&head.readUInt32BE(0)<=head.length&&/^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash|MSNV)$/.test(ascii(8,4)))return 'video/mp4';
 if(size>=32&&head.subarray(0,4).equals(Buffer.from('1a45dfa3','hex'))&&head.includes(Buffer.from([0x42,0x82,0x84,0x77,0x65,0x62,0x6d]))&&head.includes(Buffer.from('18538067','hex')))return 'video/webm';
 throw new DomainError('INVALID_MEDIA','Unsupported or incomplete media signature. Use PNG, JPEG, WebP, MP4 or WebM.');
}
export function byteRange(value:string|undefined,size:number):{start:number;end:number}|null{
 if(value===undefined)return null;
 const match=/^bytes=(\d*)-(\d*)$/.exec(value);
 const bad=()=>new DomainError('INVALID_RANGE','Requested range is unavailable.',416);
 if(!match||(!match[1]&&!match[2]))throw bad();
 const a=match[1]?Number(match[1]):null,b=match[2]?Number(match[2]):null;
 if((a!==null&&!Number.isSafeInteger(a))||(b!==null&&!Number.isSafeInteger(b)))throw bad();
 if(a===null){if(!b)throw bad();return {start:Math.max(0,size-b),end:size-1};}
 if(a>=size||(b!==null&&b<a))throw bad();
 return {start:a,end:b===null?size-1:Math.min(b,size-1)};
}
