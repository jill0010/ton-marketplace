// Signed, short-lived attestation from the same-origin Pages edge. Never accept a browser-supplied network identity.
const enc=new TextEncoder();
const hex=(bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
const key=(secret:string)=>crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
export const digest=async(value:string)=>hex(await crypto.subtle.digest("SHA-256",enc.encode(value)));
export async function guestNetwork(secret:string,ip:string){
 if(secret.length<48||!ip||ip.length>64||!(/^[0-9.]+$/.test(ip)||/^[0-9a-f:]+$/i.test(ip)))throw Error("Network unavailable");
 return hex(await crypto.subtle.sign("HMAC",await key(secret),enc.encode("freegment-ads-network-v1:"+ip.toLowerCase())));
}
async function message(network:string,time:string,token:string,body:string){return ["freegment-ads-guest-v1",network,time,await digest(token),await digest(body)].join("\n")}
export async function signGuest(secret:string,network:string,time:string,token:string,body:string){return hex(await crypto.subtle.sign("HMAC",await key(secret),enc.encode(await message(network,time,token,body))))}
export async function verifyGuest(secret:string,network:string,time:string,signature:string,token:string,body:string,now=Date.now()){
 if(secret.length<48||!(/^[a-f0-9]{64}$/.test(network))||!(/^[a-f0-9]{64}$/.test(signature))||!(/^\d{13}$/.test(time))||Math.abs(now-Number(time))>30000)return false;
 const bytes=Uint8Array.from(signature.match(/../g)!,x=>parseInt(x,16));
 return crypto.subtle.verify("HMAC",await key(secret),bytes,enc.encode(await message(network,time,token,body)));
}

 // Ads-only session; the actor is a pseudonymous UUID, never a Supabase login or wallet identity.
export const GUEST_COOKIE="__Host-fgmt-ads-guest";
export const GUEST_SESSION_TTL=7*24*60*60*1000;
const guestUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function guestActorProof(actor:string){
 return guestUuid.test(actor)?"freegment-ads-cookie-actor-v1:"+actor:null;
}
export async function makeGuestSession(secret:string,actor:string,now=Date.now()){
 if(secret.length<48||!guestActorProof(actor)||!Number.isSafeInteger(now))throw Error("Guest session unavailable");
 const payload=actor+"."+String(now+GUEST_SESSION_TTL);
 const signature=hex(await crypto.subtle.sign("HMAC",await key(secret),enc.encode("freegment-ads-cookie-v1:"+payload)));
 return payload+"."+signature;
}
export async function readGuestSession(secret:string,cookie:string,now=Date.now()){
 if(secret.length<48||cookie.length>2048)return null;
 const matches=cookie.split(";").map(x=>x.trim()).filter(x=>x.startsWith(GUEST_COOKIE+"="));
 if(matches.length!==1)return null;
 const [actor,expires,signature,...extra]=matches[0].slice(GUEST_COOKIE.length+1).split(".");
 if(extra.length||!guestActorProof(actor??"")||!(/^\d{13}$/.test(expires??""))||!(/^[a-f0-9]{64}$/.test(signature??""))||Number(expires)<=now||Number(expires)>now+GUEST_SESSION_TTL)return null;
 const bytes=Uint8Array.from(signature.match(/../g)!,x=>parseInt(x,16));
 return await crypto.subtle.verify("HMAC",await key(secret),bytes,enc.encode("freegment-ads-cookie-v1:"+actor+"."+expires))?actor:null;
}
