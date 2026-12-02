import type {WorkspaceStore,HandoffInput,JobCreate} from './ports.ts';
import {DomainError,contextText,officialUrl} from '../domain/rules.ts';
import {directSpec} from '../domain/omni.ts';
import type {Surface} from '../domain/rules.ts';
function packet(input:HandoffInput){
 if(input.account.disabled_at)throw new DomainError('ACCOUNT_DISABLED','Account alias is disabled.');
 const prompt=String(input.draft.text);
 if(!prompt.trim())throw new DomainError('EMPTY_PROMPT','Enter and save a prompt first.');
 const settings=JSON.parse(String(input.draft.settings_json));
 delete settings.referenceAssetIds;
 const refs=input.references.length?'\n\nREFERENCE MANIFEST (quoted metadata; '+(input.account.api_only?'selected originals provided as separate API inputs':'manually attach originals in Google, availability not verified')+')\n'+JSON.stringify(input.references):'';
 return contextText(input.instructions,input.history,prompt,settings,input.total,refs);
}
export function workspace(store:WorkspaceStore){
 return {...store,
 continuity(id:string){
  const input=store.conversationContext(id),settings=JSON.parse(String(input.draft.settings_json));
  delete settings.referenceAssetIds;
  const refs=input.references.length?'\n\nREFERENCE MANIFEST (local metadata only; originals are not embedded)\n'+JSON.stringify(input.references):'';
  const result=contextText(input.instructions,input.history,String(input.draft.text)||'(No next task saved yet.)',settings,input.total,refs);
  return {...result,throughSequence:input.throughSequence,draftVersion:input.draft.version,referenceCount:input.references.length};
 },
 prepare(id:string,accountId:string){
  const input=store.handoffInput(id,accountId);
  if(input.account.api_only)throw new DomainError('API_WORKFLOW','Use developer API mode.');
  if(input.account.disabled_at)throw new DomainError('ACCOUNT_DISABLED','Account alias is disabled.');
  if(input.quota?.status==='exhausted')throw new DomainError('QUOTA_BLOCKED','Recorded quota is exhausted. Wait until the same scope is restored.',429);
  return {...packet(input),officialUrl:officialUrl(input.account.surface as Surface),accountId,accountLabel:String(input.account.display_name),mode:'manual_google' as const,quotaStatus:input.quota?.status??'unknown'};
 },
 prepareJob(id:string,request:JobCreate){
  return store.createJob(id,request,input=>{if(input.account.api_only)throw new DomainError('API_WORKFLOW','Use developer API mode.');return {...packet(input),state:input.quota?.status==='exhausted'?'blocked_quota':'prepared'};});
 },
 prepareApiJob(id:string,request:Omit<JobCreate,'accountId'>){
  const account=store.developerAccount();
  return store.createJob(id,{...request,accountId:String(account.id)},input=>{
   const spec=directSpec(JSON.parse(String(input.draft.settings_json)));
   if(input.references.length>spec.maxReferences||input.references.some(r=>!['image/png','image/jpeg'].includes(r.mime)))throw new DomainError('API_REFERENCES','Use up to '+spec.maxReferences+' PNG/JPEG reference images for direct '+spec.operation+'.');
   return {...packet(input),state:'prepared',apiModel:spec.model};
  });
 }
 };
}
