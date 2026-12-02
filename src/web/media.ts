
export type Asset={id:string;project_id:string;sha256:string;bytes:number;mime:string;filename:string;role:'reference'|'output';job_id:string|null;account_id:string|null;review:'unreviewed'|'approved'|'rejected';note:string;archived_at:string|null;created_at:string};
export type ReferenceSnapshot=Pick<Asset,'id'|'filename'|'sha256'|'mime'|'review'|'note'>;
export const mediaUrl=(projectId:string,assetId:string,download=false)=>'/api/v1/media/'+projectId+'/'+assetId+(download?'?download=1':'');
export const formatBytes=(bytes:number)=>bytes>=1024*1024?(bytes/(1024*1024)).toFixed(1)+' MiB':Math.ceil(bytes/1024)+' KiB';
