// Candidate adapter contract: the trusted verifier must cryptographically verify the JWT.
import type {Binding} from "./server.ts";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Claims={sub:string;session_id:string;iss:string;aud:string|string[];role:string;exp:number};
type Identity={actor:string;session_id:string;telegram_id:string;verified_at:string;expires_at:string;live:boolean};
export type AuthPorts={
 issuer:string;now:()=>number;allowedIds:ReadonlySet<string>;
 verifyJwt:(token:string)=>Promise<Claims|null>;
 lookupLiveIdentity:(actor:string,session:string)=>Promise<Identity|null>;
};
export async function resolveJwtScope(header:string|null,p:AuthPorts):Promise<{p_actor:string;p_session:string}|null>{
 try{
  if(!header||header.length>8192||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(header))return null;
  const c=await p.verifyJwt(header.slice(7)); const now=p.now();
  if(!c||!uuid.test(c.sub)||!uuid.test(c.session_id)||c.iss!==p.issuer||c.role!=="authenticated"||!(Array.isArray(c.aud)?c.aud.includes("authenticated"):c.aud==="authenticated")||!Number.isFinite(now)||!Number.isSafeInteger(c.exp)||c.exp<=now)return null;
  return {p_actor:c.sub,p_session:c.session_id};
 }catch{return null}
}
export async function resolveVerifiedBinding(header:string|null,p:AuthPorts):Promise<Binding|null>{
 try{
  const scope=await resolveJwtScope(header,p);if(!scope)return null;
  const c={sub:scope.p_actor,session_id:scope.p_session},now=p.now();
  const i=await p.lookupLiveIdentity(c.sub,c.session_id);
  if(!i||i.live!==true||i.actor!==c.sub||i.session_id!==c.session_id||!/^[1-9][0-9]{0,19}$/.test(i.telegram_id)||!p.allowedIds.has(i.telegram_id))return null;
  const v=Date.parse(i.verified_at),e=Date.parse(i.expires_at);
  if(!Number.isFinite(v)||!Number.isFinite(e)||v>now*1000||e<=now*1000||e<=v)return null;
  return {p_actor:i.actor,p_session:i.session_id,p_id:i.telegram_id,p_verified_at:i.verified_at};
 }catch{return null}
}
