import {DomainError} from '../domain/rules.ts';
export type ProviderReply={id?:string;status:string;steps?:{type:string;content?:{type:string;mime_type?:string;data?:string}[]}[]};
const base='https://generativelanguage.googleapis.com/v1beta/interactions';
export class ProviderHttpError extends Error{
 readonly status:number;
 constructor(status:number){super('Gemini API HTTP '+status);this.status=status;}
}
export function omniProvider(key:string,transport:typeof fetch=fetch){
 async function request(method:'POST'|'GET',path:string,body?:unknown):Promise<ProviderReply>{
  const response=await transport(base+path,{method,redirect:'error',headers:{'x-goog-api-key':key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(240000)});
  if(!response.ok){await response.body?.cancel();throw new ProviderHttpError(response.status);}
  // Bounded JSON response; API supports inline base64 video. Do not follow arbitrary response URLs.
  const chunks:Buffer[]=[];let count=0;
  if(!response.body)throw new Error('Missing response');
  for await(const chunk of response.body as unknown as AsyncIterable<Uint8Array>){count+=chunk.byteLength;if(count>96*1024*1024){throw new Error('Response exceeded local limit');}chunks.push(Buffer.from(chunk));}
  const value=JSON.parse(Buffer.concat(chunks).toString('utf8')) as ProviderReply;
  if(!value||typeof value.status!=='string')throw new Error('Invalid provider response');
  if(value.id!==undefined&&(typeof value.id!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(value.id)))throw new Error('Invalid interaction ID');
  return value;
 }
 return {create:(body:unknown)=>request('POST','',body),get:(id:string)=>{
  if(!/^[A-Za-z0-9_-]{1,256}$/.test(id))throw new DomainError('INVALID_INTERACTION','Invalid stored interaction ID.');
  return request('GET','/'+id);
 }};
}
