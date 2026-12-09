// Local NSFW screening is NOT a CSAM verdict. Only exact, operator-created
// assets enrolled out-of-band are eligible for the official publication route.
export function parseOfficialDigests(raw:string):Set<string>{
 if(!raw||raw.length>6499)return new Set();
 const values=raw.split(",");if(values.length>100||values.some(x=>! /^[a-f0-9]{64}$/.test(x)))return new Set();
 return new Set(values);
}
export async function officialDigestAllowed(media:string,allowed:Set<string>):Promise<boolean>{
 if(!allowed.size||media.length>262144)return false;
 try{const bytes=Uint8Array.from(atob(media),x=>x.charCodeAt(0));
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
 return allowed.has(digest);
 }catch{return false}
}
