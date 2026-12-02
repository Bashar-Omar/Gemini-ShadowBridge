import type {Surface} from '../domain/rules.ts';
import {DomainError} from '../domain/rules.ts';
import type {WorkspaceStore} from './ports.ts';
export interface BrowserLauncher {
 status():Promise<{available:boolean;browser:string|null}>;
 open(accountId:string,surface:Surface):Promise<{browser:string;opened:boolean}>;
}
export function browserSession(store:WorkspaceStore,launcher:BrowserLauncher){
 function account(id:string){
  const a=store.accounts().find(item=>item.id===id);
  if(!a)throw new DomainError('NOT_FOUND','Google account shortcut not found.',404);
  if(a.disabled_at)throw new DomainError('ACCOUNT_DISABLED','Enable this account before opening it.');
  if(a.surface!=='gemini'&&a.surface!=='flow')throw new DomainError('INVALID_SURFACE','Unsupported Google app.');
  return {surface:a.surface as Surface,quota:a.quota_status};
 }
 return {
  status:()=>launcher.status(),
  async openAccount(id:string){const a=account(id);return launcher.open(id,a.surface);},
  async openRequest(id:string){
   const {job,apiRun}=store.getJob(id);
   if(job.state==='blocked_quota'&&!apiRun)throw new DomainError('QUOTA_BLOCKED','Recorded quota is exhausted. Verify availability on the same account before submitting.',429);
   if(apiRun||!['prepared','user_submitted','needs_reconciliation'].includes(String(job.state)))throw new DomainError('BROWSER_WORKFLOW','This request cannot open a subscription session.');
   store.assertChatActive(String(job.chat_id));
   const aid=String(job.account_id),a=account(aid);
   if(job.state==='prepared'&&a.quota==='exhausted')throw new DomainError('QUOTA_BLOCKED','Recorded quota is exhausted. Verify availability on the same account before submitting.',429);
   if(job.surface!==a.surface)throw new DomainError('BROWSER_WORKFLOW','Account app no longer matches the saved request.');
   return launcher.open(aid,a.surface);
  }
 };
}
