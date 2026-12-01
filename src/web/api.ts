let session='';
export async function api<T>(path:string,method='GET',body?:unknown):Promise<T>{
 if(!session){const r=await fetch('/api/v1/session');if(!r.ok)throw new Error('Cannot start local session.');session=(await r.json()).data.token;}
 const r=await fetch('/api/v1'+path,{method,headers:{'x-shadowbridge-session':session,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const result=await r.json();if(!r.ok){if(r.status===401)session='';throw new Error(result.error?.message??'Local request failed.');}return result.data as T;
}
