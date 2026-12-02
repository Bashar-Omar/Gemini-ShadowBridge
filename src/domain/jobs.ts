import {DomainError} from './rules.ts';
export type JobState='prepared'|'blocked_quota'|'user_submitted'|'needs_reconciliation'|'succeeded'|'failed'|'cancelled';
export type JobAction='mark_submitted'|'resume'|'import_text'|'report_failed'|'cancel';
export function nextJobState(state:JobState,action:JobAction,context:{quota:unknown;disabled:boolean;operation:unknown}):JobState {
 if(action==='mark_submitted'&&state==='prepared'){
  if(context.disabled)throw new DomainError('ACCOUNT_DISABLED','Account alias is disabled.');
  if(context.quota==='exhausted')return 'blocked_quota';
  return 'user_submitted';
 }
 if(action==='resume'&&state==='blocked_quota'){
  if(context.disabled)throw new DomainError('ACCOUNT_DISABLED','Account alias is disabled.');
  if(context.quota!=='available')throw new DomainError('QUOTA_BLOCKED','Confirm restored quota on the same account before resuming.',429);
  return 'prepared';
 }
 if(action==='cancel'&&(state==='prepared'||state==='blocked_quota'))return 'cancelled';
 if((state==='user_submitted'||state==='needs_reconciliation')&&action==='report_failed')return 'failed';
 if((state==='user_submitted'||state==='needs_reconciliation')&&action==='import_text'){
  if(context.operation!=='text')throw new DomainError('MEDIA_REQUIRED','Image and video jobs require a validated media import.');
  return 'succeeded';
 }
 throw new DomainError('INVALID_TRANSITION','This action is not available for the current job state.');
}
