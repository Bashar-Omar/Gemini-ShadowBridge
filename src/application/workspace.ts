import type {WorkspaceStore} from './ports.ts';
import {DomainError,contextText,officialUrl} from '../domain/rules.ts';
import type {Surface} from '../domain/rules.ts';
export function workspace(store:WorkspaceStore){
 return {...store,prepare(id:string,accountId:string){
  const input=store.handoffInput(id,accountId);
  if(input.account.disabled_at)throw new DomainError('ACCOUNT_DISABLED','Account alias is disabled.');
  if(input.quota?.status==='exhausted')throw new DomainError('QUOTA_BLOCKED','Recorded quota is exhausted. Wait until the same scope is restored.',429);
  const prompt=String(input.draft.text);
  if(!prompt.trim())throw new DomainError('EMPTY_PROMPT','Enter and save a prompt first.');
  const packet=contextText(input.instructions,input.history,prompt,JSON.parse(String(input.draft.settings_json)),input.total);
  return {...packet,officialUrl:officialUrl(input.account.surface as Surface),accountId,accountLabel:String(input.account.display_name),mode:'manual_google' as const,quotaStatus:input.quota?.status??'unknown'};
 }};
}
