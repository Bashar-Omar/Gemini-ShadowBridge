import {setTimeout as delay} from 'node:timers/promises';
export const localUrl='http://127.0.0.1:4317/';
export type Probe='ready'|'offline'|'incompatible';
export async function probeLocal(transport:typeof fetch=fetch):Promise<Probe>{
 let response:Response;
 try{response=await transport(localUrl+'api/v1/health',{redirect:'error',signal:AbortSignal.timeout(1200)});}catch{return 'offline';}
 if(!response.ok){await response.body?.cancel();return 'incompatible';}
 try{
  // Bound the response from an unrelated process listening on the same port.
  const chunks:Uint8Array[]=[];let size=0;
  if(!response.body)return 'incompatible';
  for await(const chunk of response.body as unknown as AsyncIterable<Uint8Array>){
   size+=chunk.byteLength;if(size>4096)return 'incompatible';chunks.push(chunk);
  }
  const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  return body?.data?.status==='ok'&&body.data.application==='gemini-shadowbridge'&&body.data.launcherProtocol===1?'ready':'incompatible';
 }catch{return 'incompatible';}
}
export async function ensureLocal({probe=probeLocal,start,wait=()=>delay(400),attempts=60}:{probe?:()=>Promise<Probe>;start:()=>Promise<void>;wait?:()=>Promise<unknown>;attempts?:number}){
 const initial=await probe();
 if(initial==='ready')return 'already_running' as const;
 if(initial==='incompatible')throw new Error('Port 4317 is occupied by a different or incompatible service. Stop it explicitly; no process was terminated.');
 await start();
 for(let i=0;i<attempts;i++){
  await wait();
  const status=await probe();
  if(status==='ready')return 'started' as const;
  if(status==='incompatible')throw new Error('A different service answered on port 4317. No process was terminated.');
 }
 throw new Error('Local workspace did not become ready. Inspect the private launcher logs. Do not delete the instance lock while a server is running.');
}
