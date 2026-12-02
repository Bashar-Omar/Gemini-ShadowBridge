import {DomainError} from './rules.ts';
export const omniModel='gemini-omni-1.2-flash';
export const referenceBudget=12*1024*1024;
export type OmniSettings={type:'video';aspect_ratio:'9:16'|'16:9';duration:string;resolution:'360p'|'720p'};
export function omniSettings(settings:Record<string,unknown>):OmniSettings{
 if(settings.operation!=='video')throw new DomainError('API_VIDEO_ONLY','Direct API mode currently supports video jobs only.');
 if(settings.modelLabel&&settings.modelLabel!==omniModel)throw new DomainError('API_MODEL','Use '+omniModel+' or leave model label empty.');
 const ratio=settings.aspectRatio??'9:16',duration=settings.durationSeconds??3,resolution=settings.resolution??'360p';
 if(ratio!=='9:16'&&ratio!=='16:9')throw new DomainError('API_RATIO','Omni supports 9:16 or 16:9.');
 if(typeof duration!=='number'||!Number.isInteger(duration)||duration<3||duration>15)throw new DomainError('API_DURATION','Choose 3 to 15 whole seconds.');
 if(resolution!=='360p'&&resolution!=='720p')throw new DomainError('API_RESOLUTION','Initial API mode supports 360p or 720p.');
 return {type:'video',aspect_ratio:ratio,duration:duration+'s',resolution};
}
export type ApiRunPublic={model:string;status:string;interaction_id:string|null;error_code:string|null};
