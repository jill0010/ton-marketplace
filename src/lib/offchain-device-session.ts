// R5 A: device-readiness session state machine, not payment authorization.
export type R5WalletState="disconnected"|"connecting"|"verifying"|"testnet_connected"|"failed"|"expired";
const need=(v:unknown,m:string)=>{if(!v)throw Error(m)};
const pattern=/^offchain-test-v1:[0-9a-f]{64}$/;
const raw=/^0:[a-f0-9]{64}$/;
const obj=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
export const r5ManifestUrl="https://freegment.com/freegment-tonconnect-manifest.json";
export function validateR5WalletLink(link:string,payload:string):string{
 need(typeof link==="string"&&link.length<=8192&&pattern.test(payload),"Invalid connection link");
 const u=new URL(link);
 need(u.origin==="https://app.tonkeeper.com"&&(u.pathname==="/ton-connect"||u.pathname==="/ton-connect/")&&!u.username&&!u.password&&!u.hash&&!u.searchParams.has("e"),"Unexpected wallet link");
 for(const k of ["v","id","r"])need(u.searchParams.getAll(k).length===1,"Invalid connection parameters");
 need(u.searchParams.get("v")==="2"&&/^[a-f0-9]{64}$/.test(u.searchParams.get("id")??""),"Invalid connection identity");
 const r=obj(JSON.parse(u.searchParams.get("r")??""));
 need(r&&r.manifestUrl===r5ManifestUrl&&Array.isArray(r.items)&&r.items.length===2,"Unexpected connection request");
 const items=r!.items as unknown[],addr=items.map(obj).find(x=>x?.name==="ton_addr"),proof=items.map(obj).find(x=>x?.name==="ton_proof");
 need(addr&&proof&&proof.payload===payload&&(addr.network===undefined||addr.network==="-3"),"Unexpected proof request");
 return link;
}
function observation(w:unknown,payload:string){
 const x=obj(w),a=obj(x?.account),items=obj(x?.connectItems),item=obj(items?.tonProof),p=obj(item?.proof);
 if(!a||a.chain!=="-3"||typeof a.address!=="string"||!raw.test(a.address)||a.address==="0:"+"0".repeat(64)||typeof a.walletStateInit!=="string"||!a.walletStateInit.length||a.walletStateInit.length>6144||!p||p.payload!==payload)return null;
 if(a.publicKey!==undefined&&(typeof a.publicKey!=="string"||!/^[a-f0-9]{64}$/.test(a.publicKey)))return null;
 const body={action:"verify-offchain-test-wallet-proof",network:a.chain,address:a.address,state_init:a.walletStateInit,public_key:a.publicKey,proof:structuredClone(p)};
 return {body,key:JSON.stringify([a.chain,a.address,a.walletStateInit,a.publicKey??null,p.payload,p.timestamp,p.signature,p.domain])};
}
// JWT claims here are only local continuity hints. The server verifies its
// authenticated session and consumes the challenge, never trusts this hint.
export function r5SessionBinding(session:unknown,identity:unknown):string|null{
 try{
  const s=obj(session),u=obj(s?.user),i=obj(identity);
  if(typeof s?.access_token!=="string"||typeof u?.id!=="string"||typeof i?.telegram_id!=="string"||!/^\d{1,20}$/.test(i.telegram_id))return null;
  const jwt=s.access_token.split(".");if(jwt.length!==3)return null;
  const b=jwt[1].replaceAll("-","+").replaceAll("_","/"),claims=obj(JSON.parse(atob(b+"=".repeat((4-b.length%4)%4))));
  if(claims?.sub!==u.id||typeof claims.session_id!=="string"||! /^[a-f0-9-]{36}$/.test(claims.session_id))return null;
  return JSON.stringify([u.id,claims.session_id,i.telegram_id]);
 }catch{return null}
}
// Local continuity only; never a substitute for server authorization.
export function sameR5SessionBinding(before:unknown,identity:unknown,after:unknown,currentIdentity:unknown):boolean{
 const expected=r5SessionBinding(before,identity);
 return expected!==null&&expected===r5SessionBinding(after,currentIdentity);
}
export function createR5WalletSession(d:{payload:string;deadline:number;now:()=>number;current:()=>unknown;verify:(body:Record<string,unknown>)=>Promise<boolean>;onState:(s:R5WalletState)=>void;terminate:()=>void}){
 need(pattern.test(d.payload)&&Number.isSafeInteger(d.deadline)&&d.deadline>d.now()&&d.deadline<=d.now()+120,"Invalid proof window");
 let state:R5WalletState="connecting",closed=false,acceptedKey:string|null=null,verifiedUntil=0;
 const emit=(s:R5WalletState)=>{state=s;try{d.onState(s)}catch{/* A display callback cannot interfere with security state or cleanup. */}};
 const end=(s:R5WalletState)=>{if(closed)return;closed=true;emit(s);d.terminate()};
 function tick(){
  if(closed)return;
  const n=d.now();
  if(!Number.isSafeInteger(n)||n<=0||n>=(state==="testnet_connected"?verifiedUntil:d.deadline))end("expired");
 }
 async function observe(w:unknown){
  tick();if(closed)return;
  if(w===null||w===undefined){if(acceptedKey!==null)end("disconnected");return}
  try{
   const o=observation(w,d.payload);
   if(!o){end("failed");return}
   if(acceptedKey!==null){if(acceptedKey!==o.key)end("failed");return}
   acceptedKey=o.key;emit("verifying");
   const ok=await d.verify(o.body);tick();if(closed)return;
   if(!ok||observation(d.current(),d.payload)?.key!==acceptedKey){end("failed");return}
   // Shorter than the server's five-minute proof TTL. This is display
   // state, not an authenticated entitlement, and never authorizes payment.
   verifiedUntil=d.now()+240;emit("testnet_connected");
  }catch{end("failed")}
 }
 return {observe,tick,fail:()=>end("failed"),close:()=>end("disconnected"),state:()=>state};
}
