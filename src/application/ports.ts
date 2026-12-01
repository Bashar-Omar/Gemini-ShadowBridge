import type {Surface} from '../domain/rules.ts';
export type Row=Record<string,unknown>;
export type ProjectEdit={name?:string;archived?:boolean;version:number};
export type ChatEdit={title?:string;archived?:boolean;version:number};
export type DraftEdit={text:string;settings:Record<string,unknown>;version:number};
export type AccountEdit={displayName?:string;profileLabel?:string;confirmed?:boolean;disabled?:boolean};
export type QuotaInput={status:'unknown'|'available'|'exhausted';remaining?:number;unit?:string};
export interface WorkspaceStore {
 projects():Row[];
 createProject(name:string,content:string):Row;
 editProject(id:string,input:ProjectEdit):Row;
 instructions(id:string):Row|undefined;
 saveInstructions(id:string,content:string,expected:number):Row|undefined;
 chats(id:string):Row[];
 createChat(id:string,title:string):Row;
 editChat(id:string,input:ChatEdit):Row;
 thread(id:string):{messages:Row[];draft:Row};
 saveDraft(id:string,input:DraftEdit):Row;
 appendMessage(id:string,role:'user'|'assistant',content:string):Row;
 accounts():Row[];
 createAccount(name:string,surface:Surface,profileLabel?:string):Row;
 editAccount(id:string,input:AccountEdit):Row;
 observeQuota(id:string,input:QuotaInput):Row;
 handoffInput(id:string,accountId:string):{account:Row;quota:Row|undefined;draft:Row;instructions:string;history:{role:string;content:string}[];total:number};
}
