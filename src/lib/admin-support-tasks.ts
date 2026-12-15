type AdminTaskKey={id:string;revision:number;module:string;source_ref:string;state:string;assignee:string|null;archived_at?:string|null};
export function uniqueAdminTasks<T extends {id:string;revision:number}>(tasks:readonly T[]):T[]{
 const byId=new Map<string,T>();
 for(const task of tasks){const previous=byId.get(task.id);if(!previous||task.revision>previous.revision)byId.set(task.id,task);}
 return [...byId.values()];
}
export function isBotSupportTask(task:Pick<AdminTaskKey,"module"|"source_ref">):boolean{
 return task.module==="support"&&/^bot-support:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(task.source_ref);
}
export function ownedSupportTasks<T extends AdminTaskKey>(tasks:readonly T[],wallet:string):T[]{
 return uniqueAdminTasks(tasks).filter(t=>isBotSupportTask(t)&&t.state==="claimed"&&t.assignee===wallet&&!t.archived_at);
}
