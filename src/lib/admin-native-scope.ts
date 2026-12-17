// Local continuity hint only: never grants server authorization.
const obj=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export type AdminNativeScope={key:string;actor:string;aal:"aal1"|"aal2";expiresAt:number};
export function nativeSessionScope(session:unknown,now:number,anonymous:boolean):AdminNativeScope|null{
 try{
  const s=obj(session),u=obj(s?.user);
  if(typeof s?.access_token!=="string"||typeof u?.id!=="string"||!uuid.test(u.id)||u.is_anonymous!==anonymous||!Number.isSafeInteger(now)||now<0)return null;
  const parts=s.access_token.split(".");
  if(parts.length!==3||parts[1].length>16384||!/^[A-Za-z0-9_-]+$/.test(parts[1]))return null;
  const b=parts[1].replaceAll("-","+").replaceAll("_","/");
  const c=obj(JSON.parse(atob(b+"=".repeat((4-b.length%4)%4))));
  if(c?.sub!==u.id||typeof c.session_id!=="string"||!uuid.test(c.session_id)||!(c.aal==="aal1"||c.aal==="aal2")||typeof c.exp!=="number"||!Number.isSafeInteger(c.exp))return null;
  const expiresAt=c.exp*1000;
  if(!Number.isSafeInteger(expiresAt)||expiresAt<=now)return null;
  return {key:JSON.stringify([u.id,c.session_id]),actor:u.id,aal:c.aal,expiresAt};
 }catch{return null}
}
export function adminNativeScope(session:unknown,now:number):AdminNativeScope|null{return nativeSessionScope(session,now,false)}
export function sameAdminNativeSession(before:AdminNativeScope|null,after:AdminNativeScope|null){return !!before&&!!after&&before.key===after.key}
