// Telegram production Ed25519 verification (no Bot token needed for modern clients).
// https://core.telegram.org/bots/webapps#validating-data-for-third-party-use
const productionKey="e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d";
const encoder=new TextEncoder();
const bytes=s=>Uint8Array.from(s.match(/../g)??[],x=>parseInt(x,16));
export const miniAppPages=Object.freeze(["marketplace","assets","orders","auctions","store"]);
export const miniAppOrigin="https://freegment.com";
export const miniAppLifetime=900;
// Public Bot ID independently verified by production getMe (2026-12-17).
// Never trust an incoming ID or require a project secret for this non-secret value.
export const customerBotId="9247468922";
export const validBotId=x=>typeof x==="string"&&/^[1-9][0-9]{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
function parse(raw){
 if(typeof raw!=="string"||raw.length<20||raw.length>12000||/%(?![0-9a-f]{2})/i.test(raw))return null;
 const fields=new Map();
 try{
  for(const part of raw.split("&")){
   const at=part.indexOf("=");if(at<1)return null;
   const key=decodeURIComponent(part.slice(0,at).replace(/\+/g," ")),value=decodeURIComponent(part.slice(at+1).replace(/\+/g," "));
   if(!/^[a-z][a-z0-9_]{0,63}$/.test(key)||fields.has(key)||/[\r\n\0]/.test(value))return null;
   fields.set(key,value);
  }
 }catch{return null}
 if(fields.size>40||!/^\d{10}$/.test(fields.get("auth_date")??"")||!(/^[0-9a-f]{64}$/.test(fields.get("hash")??"")))return null;
 return fields;
}
const canonical=(fields,exclude)=>[...fields.entries()].filter(([k])=>!exclude.includes(k)).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+"="+v).join("\n");
function decodeSignature(s){
 if(typeof s!=="string"||!(/^[A-Za-z0-9_-]{86}(?:==)?$/.test(s)))return null;
 try{const v=Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").replace(/=+$/,"")+"=="),c=>c.charCodeAt(0));return v.length===64?v:null}catch{return null}
}
async function hmacKey(key){return crypto.subtle.importKey("raw",key,{name:"HMAC",hash:"SHA-256"},false,["sign","verify"])}
// The injected public key is used ONLY by offline tests. Never accept it in a request.
export async function verifyMiniApp(raw,botId,token,now=Math.floor(Date.now()/1000),publicKey=productionKey){
 if(!validBotId(botId)||!Number.isSafeInteger(now))return null;
 const fields=parse(raw);if(!fields)return null;
 const auth=Number(fields.get("auth_date"));if(auth>now+30||auth+miniAppLifetime<=now)return null;
 try{
  let verified=false;
  if(fields.has("signature")){
   const signature=decodeSignature(fields.get("signature"));if(!signature)return null;
   const key=await crypto.subtle.importKey("raw",bytes(publicKey),{name:"Ed25519"},false,["verify"]);
   verified=await crypto.subtle.verify("Ed25519",key,signature,encoder.encode(botId+":WebAppData\n"+canonical(fields,["hash","signature"])));
  }else if(typeof token==="string"&&token.startsWith(botId+":")&&/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)){
   // Optional legacy clients without signature. Never fall back after a bad Ed25519 signature.
   const seed=await crypto.subtle.sign("HMAC",await hmacKey(encoder.encode("WebAppData")),encoder.encode(token));
   verified=await crypto.subtle.verify("HMAC",await hmacKey(seed),bytes(fields.get("hash")),encoder.encode(canonical(fields,["hash"])));
  }
  if(!verified)return null;
  const user=JSON.parse(fields.get("user")??"null");
  if(!user||typeof user!=="object"||Array.isArray(user)||!Number.isSafeInteger(user.id)||user.id<=0||user.id>4503599627370495||user.is_bot===true)return null;
  const safeName=x=>typeof x==="string"&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(x)?Array.from(x.trim()).slice(0,80).join(""):"";
  const displayName=Array.from([safeName(user.first_name),safeName(user.last_name)].filter(Boolean).join(" ")).slice(0,80).join("");
  const username=typeof user.username==="string"&&/^[A-Za-z0-9_]{1,32}$/.test(user.username)?user.username:null;
  // start_param is covered by the same verified signature; never trust the GET parameter.
  const start=fields.get("start_param");
  return {id:String(user.id),expiresAt:auth+miniAppLifetime,profile:{displayName:displayName||null,username},...(start!==undefined?{startParam:start}:{})};
 }catch{return null}
}
