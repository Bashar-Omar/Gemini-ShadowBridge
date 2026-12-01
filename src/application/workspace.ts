import type {WorkspaceStore,HandoffInput,JobCreate} from './ports.ts';
import {DomainError,contextText,officialUrl} from '../domain/rules.ts';
import type {Surface} from '../domain/rules.ts';
function packet(input:HandoffInput){
 if(input.account.disabled_at)throw new DomainError('ACCOUNT_DISABLED','Account alias is disabled.');
 const prompt=String(input.draft.text);
 if(!prompt.trim())throw new DomainError('EMPTY_PROMPT','Enter and save a prompt first.');
 const settings=JSON.parse(String(input.draft.settings_json));
 delete settings.referenceAssetIds;
 const refs=input.references.length?'\n\nREFERENCE MANIFEST (quoted metadata; manually attach originals in Google, availability not verified)\n'+JSON.stringify(input.references):'';
 return contextText(input.instructions,input.history,prompt,{...settings,referenceManifest:refs||undefined},input.total);
}
export function workspace(store:WorkspaceStore){
 return {...store,
 prepare(id:string,accountId:string){
  const input=store.handoffInput(id,accountId);
  if(input.account.disabled_at)throw new DomainError('ACCOUNT_DISABLED','Account alias is disabled.');
  if(input.quota?.status==='exhausted')throw new DomainError('QUOTA_BLOCKED','Recorded quota is exhausted. Wait until the same scope is restored.',429);
  return {...packet(input),officialUrl:officialUrl(input.account.surface as Surface),accountId,accountLabel:String(input.account.display_name),mode:'manual_google' as const,quotaStatus:input.quota?.status??'unknown'};
 },
 prepareJob(id:string,request:JobCreate){
  return store.createJob(id,request,input=>({...packet(input),state:input.quota?.status==='exhausted'?'blocked_quota':'prepared'}));
 }
 };
}
