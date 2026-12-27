type Coordinator={subscribe(fn:()=>void):()=>void;exclusive<T>(live:()=>boolean,run:()=>Promise<T>):Promise<T>;close():void};
export function createAdminAuthCoordinator(locks:LockManager,channel:BroadcastChannel):Coordinator;
export function subscribeAdminInvalidation(fn:()=>void):()=>void;
export function exclusiveAdminAuth<T>(live:()=>boolean,run:()=>Promise<T>):Promise<T>;
