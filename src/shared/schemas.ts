import {z} from 'zod';
const name=z.string().trim().min(1).max(100);
const version=z.number().int().nonnegative();
export const id=z.string().uuid();
export const projectCreate=z.object({name,instructions:z.string().max(8000).default('')}).strict();
export const projectEdit=z.object({name:name.optional(),archived:z.boolean().optional(),version}).strict();
export const chatCreate=z.object({title:name}).strict();
export const chatEdit=z.object({title:name.optional(),archived:z.boolean().optional(),version}).strict();
export const instructionEdit=z.object({content:z.string().max(8000),version}).strict();
export const settings=z.object({operation:z.enum(['text','image','video']).optional(),aspectRatio:z.enum(['1:1','9:16','16:9']).optional(),durationSeconds:z.number().int().min(1).max(60).optional(),resolution:z.string().max(30).optional(),modelLabel:z.string().max(100).optional(),referenceAssetIds:z.array(id).max(8).refine(ids=>new Set(ids).size===ids.length,'Duplicate references').optional()}).strict();
export const draftEdit=z.object({text:z.string().max(10000),settings,version}).strict();
export const messageCreate=z.object({role:z.enum(['user','assistant']),content:z.string().trim().min(1).max(10000)}).strict();
export const accountCreate=z.object({displayName:z.string().trim().min(1).max(80),surface:z.enum(['gemini','flow']),profileLabel:z.string().max(80).optional()}).strict();
export const accountEdit=z.object({displayName:z.string().trim().min(1).max(80).optional(),profileLabel:z.string().max(80).optional(),confirmed:z.boolean().optional(),disabled:z.boolean().optional()}).strict();
export const quotaCreate=z.object({status:z.enum(['unknown','available','exhausted']),remaining:z.number().int().nonnegative().optional(),unit:z.string().max(30).optional()}).strict();
export const prepare=z.object({accountId:id}).strict();

export const jobCreate=z.object({accountId:id,draftVersion:version,idempotencyKey:id,reuseActive:z.literal(true).optional()}).strict();
export const jobAction=z.discriminatedUnion('action',[
 z.object({action:z.literal('mark_submitted'),confirmedIdentity:z.literal(true)}).strict(),
 z.object({action:z.literal('resume')}).strict(),
 z.object({action:z.literal('cancel')}).strict(),
 z.object({action:z.literal('import_text'),content:z.string().trim().min(1).max(10000),confirmedIdentity:z.literal(true).optional()}).strict(),
 z.object({action:z.literal('report_failed'),content:z.string().trim().min(1).max(500)}).strict()
]);

export const assetReview=z.object({review:z.enum(['unreviewed','approved','rejected']).optional(),note:z.string().max(500).optional(),archived:z.boolean().optional()}).strict();
export const assetUpload=z.object({filename:z.string().min(1).max(255),jobId:id.optional(),confirmedIdentity:z.literal('true').optional()}).strict().refine(q=>!q.confirmedIdentity||!!q.jobId,'Result confirmation requires jobId');
export const assetList=z.object({before:id.optional()}).strict();

export const olderMessages=z.object({before:z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).strict();
