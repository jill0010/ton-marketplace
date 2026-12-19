import {adminNativeScope,type AdminNativeScope} from "./admin-native-scope.ts";
import {sameAdminAuthority} from "./admin-operation-scope.ts";
const statePattern=/^[A-Za-z0-9_-]{43}$/;
type Marker={state:string;key:string;actor:string;aal:"aal1"|"aal2";issued:number;expires:number};
export function adminTelegramMarker(state:string,expected:AdminNativeScope,now:number):Marker{
 if(!statePattern.test(state)||!Number.isSafeInteger(now)||now<0||expected.expiresAt<=now)throw Error("Invalid administrator Telegram state");
 return {state,key:expected.key,actor:expected.actor,aal:expected.aal,issued:now,expires:Math.min(now+300000,expected.expiresAt)};
}
export function readAdminTelegramCallback(value:string|null,params:URLSearchParams,session:unknown,now:number){
 const m=JSON.parse(value??"null") as Marker|null;
 const expected=adminNativeScope(session,now),state=params.get("state"),code=params.get("code");
 if(!m||!expected||!Number.isSafeInteger(now)||!Number.isSafeInteger(m.issued)||!Number.isSafeInteger(m.expires)||now<m.issued||now>=m.expires||m.expires>m.issued+300000||!statePattern.test(m.state)||params.has("error")||params.getAll("state").length!==1||params.getAll("code").length!==1||state!==m.state||!code||code.length>4096||!sameAdminAuthority(expected,{key:m.key,actor:m.actor,aal:m.aal,expiresAt:m.expires})||expected.actor!==m.actor)throw Error("Administrator Telegram callback invalid");
 return {expected,state,code};
}
