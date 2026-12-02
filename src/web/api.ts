let session='';
async function getSession(){
 if(!session){const r=await fetch('/api/v1/session');if(!r.ok)throw new Error('Cannot start local session.');session=(await r.json()).data.token;}
 return session;
}
export async function api<T>(path:string,method='GET',body?:unknown):Promise<T>{
 await getSession();
 const r=await fetch('/api/v1'+path,{method,headers:{'x-shadowbridge-session':session,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const result=await r.json();if(!r.ok){if(r.status===401)session='';throw new Error(result.error?.message??'Local request failed.');}return result.data as T;
}

export async function uploadAsset<T>(projectId:string,file:File,jobId?:string,confirmedIdentity?:true):Promise<T>{
 await getSession();
 const q=new URLSearchParams({filename:file.name});if(jobId)q.set('jobId',jobId);if(confirmedIdentity)q.set('confirmedIdentity','true');
 const r=await fetch('/api/v1/projects/'+projectId+'/assets?'+q,{method:'POST',headers:{'x-shadowbridge-session':session,'Content-Type':'application/octet-stream'},body:file});
 const result=await r.json();if(!r.ok){if(r.status===401)session='';throw new Error(result.error?.message??'Import failed.');}return result.data as T;
}
