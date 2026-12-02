import {DomainError} from '../domain/rules.ts';
export type ProviderReply={id?:string;status:string;steps?:{type:string;content?:{type:string;mime_type?:string;data?:string;text?:string}[]}[]};
const base='https://generativelanguage.googleapis.com/v1beta/interactions';
export class ProviderHttpError extends Error{
 readonly status:number;
 readonly code:string;
 constructor(status:number,code='HTTP_'+status){super('Gemini API HTTP '+status);this.status=status;this.code=code;}
}
// Never persist arbitrary upstream error text (may contain secrets or user content).
export async function safeProviderError(response:Response){
 const fallback='HTTP_'+response.status;
 if(response.status!==429){await response.body?.cancel();return new ProviderHttpError(response.status,fallback);}
 try{
  if(!response.body)return new ProviderHttpError(429,fallback);
  const chunks:Buffer[]=[];let n=0;
  for await(const chunk of response.body as unknown as AsyncIterable<Uint8Array>){n+=chunk.byteLength;if(n>32768)throw new Error('error body limit');chunks.push(Buffer.from(chunk));}
  const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const details=Array.isArray(data?.error?.details)?data.error.details:[];
  const quota=details.filter((d:{'@type'?:string})=>d?.['@type']==='type.googleapis.com/google.rpc.QuotaFailure').flatMap((d:{violations?:unknown[]})=>Array.isArray(d.violations)?d.violations:[]);
  const zero=quota.some((v:{quotaValue?:string|number})=>v?.quotaValue==='0'||v?.quotaValue===0);
  const free=quota.some((v:{quotaMetric?:string;quotaId?:string})=>/free.?tier/i.test(String(v?.quotaMetric??'')+' '+String(v?.quotaId??'')));
  const code=zero?'HTTP_429_ZERO_QUOTA':free?'HTTP_429_FREE_TIER':quota.length?'HTTP_429_QUOTA':fallback;
  return new ProviderHttpError(429,code);
 }catch{return new ProviderHttpError(429,fallback);}
}
export function omniProvider(key:string,transport:typeof fetch=fetch){
 async function request(method:'POST'|'GET',path:string,body?:unknown):Promise<ProviderReply>{
  const response=await transport(base+path,{method,redirect:'error',headers:{'x-goog-api-key':key,'Content-Type':'application/json','Api-Revision':'2026-05-20'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(240000)});
  if(!response.ok)throw await safeProviderError(response);
  // Bounded JSON response; API supports inline base64 video. Do not follow arbitrary response URLs.
  const chunks:Buffer[]=[];let count=0;
  if(!response.body)throw new Error('Missing response');
  for await(const chunk of response.body as unknown as AsyncIterable<Uint8Array>){count+=chunk.byteLength;if(count>96*1024*1024){throw new Error('Response exceeded local limit');}chunks.push(Buffer.from(chunk));}
  const value=JSON.parse(Buffer.concat(chunks).toString('utf8')) as ProviderReply;
  if(!value||typeof value.status!=='string')throw new Error('Invalid provider response');
  if(value.id!==undefined&&(typeof value.id!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(value.id)))throw new Error('Invalid interaction ID');
  return value;
 }
 return {async modelMetadata(model:string){
  if(!/^[a-z0-9.-]{1,100}$/.test(model))throw new DomainError('API_MODEL','Invalid model.');
  const response=await transport('https://generativelanguage.googleapis.com/v1beta/models/'+model,{method:'GET',redirect:'error',headers:{'x-goog-api-key':key},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw await safeProviderError(response);
  const chunks:Buffer[]=[];let bytes=0;
  if(!response.body)throw new Error('Missing model metadata');
  for await(const chunk of response.body as unknown as AsyncIterable<Uint8Array>){bytes+=chunk.byteLength;if(bytes>256*1024)throw new Error('Model metadata too large');chunks.push(Buffer.from(chunk));}
  const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(value?.name!=='models/'+model)throw new Error('Unexpected model metadata');
  return true;
 },create:(body:unknown)=>request('POST','',body),get:(id:string)=>{
  if(!/^[A-Za-z0-9_-]{1,256}$/.test(id))throw new DomainError('INVALID_INTERACTION','Invalid stored interaction ID.');
  return request('GET','/'+id);
 }};
}
