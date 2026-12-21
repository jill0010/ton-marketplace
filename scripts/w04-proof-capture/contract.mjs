// Capture-only boundary. The owner-local signed executor remains the authority:
// verified native session + real TON proof crypto, exact permit and DB preimage.
const hex64 = /^[0-9a-f]{64}$/;
const walletId = /^0:[0-9a-f]{64}$/;
const isHex64 = s => typeof s==='string' && hex64.test(s);
const deny = new Set(['freegment.com','www.freegment.com','ton-marketplace-cvj.pages.dev']);
const fail = () => { throw Error('W04_CAPTURE_HOLD'); };
const exact = (v, keys) => v !== null && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));
const now = () => Math.floor(Date.now()/1000);
const enc = new TextEncoder();
function b64(s, max, size) {
  if(typeof s !== 'string' || !s || s.length > max || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) fail();
  let bytes;
  try { bytes=Uint8Array.from(atob(s),c=>c.charCodeAt(0)); } catch { fail(); }
  if(btoa(String.fromCharCode(...bytes))!==s || (size !== undefined && bytes.length!==size)) fail();
  return bytes;
}
export function httpsUrl(value, originOnly=false) {
  if(typeof value!=='string') fail();
  let u; try {u=new URL(value)} catch {fail()}
  if(u.protocol!=='https:' || u.username || u.password || u.port || u.search || u.hash ||
    deny.has(u.hostname) || u.hostname==='localhost' || !u.hostname.includes('.') ||
    !/^[a-z0-9.-]+$/.test(u.hostname) || /^\d+(\.\d+)+$/.test(u.hostname) ||
    (originOnly && (u.origin!==value || u.hostname.length>128))) fail();
  return u;
}
export function captureConfig(c) {
  if(!exact(c,['origin','targetSha256','publicKey','walletSource']) ||
    !isHex64(c.targetSha256)) fail();
  httpsUrl(c.origin,true); b64(c.publicKey,44,32);
  const w=c.walletSource;
  if(exact(w,['jsBridgeKey'])) {
    if(typeof w.jsBridgeKey!=='string' || !/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(w.jsBridgeKey) ||
      ['constructor','prototype','__proto__'].includes(w.jsBridgeKey)) fail();
  } else if(exact(w,['universalLink','bridgeUrl'])) {
    httpsUrl(w.universalLink); httpsUrl(w.bridgeUrl);
  } else fail();
  return Object.freeze({...c,walletSource:Object.freeze({...w})});
}
export function checkOrigin(c, actualOrigin, secureTopLevel) {
  if(secureTopLevel!==true || actualOrigin!==c.origin) fail();
}
function challengeShape(p,c,at) {
  if(!exact(p,['scope','origin','targetSha256','permitId','nonce','wallet','issuedAt','expiresAt']) ||
     p.scope!=='W04_TARGET_ROOT_ACTIVATION_CAPTURE' || p.origin!==c.origin ||
     p.targetSha256!==c.targetSha256 || !isHex64(p.permitId) ||
     !isHex64(p.nonce) || (typeof p.wallet!=='string' || !walletId.test(p.wallet)) ||
     !Number.isSafeInteger(p.issuedAt) || !Number.isSafeInteger(p.expiresAt) ||
     p.issuedAt<=0 || p.issuedAt>at || p.expiresAt<=at ||
     p.expiresAt-p.issuedAt<1 || p.expiresAt-p.issuedAt>300) fail();
}
export async function verifyChallenge(text,config,actualOrigin,secureTopLevel,clock=now) {
  const c=captureConfig(config);
  checkOrigin(c,actualOrigin,secureTopLevel);
  if(typeof text!=='string' || enc.encode(text).length>8192) fail();
  let envelope,p;
  try { envelope=JSON.parse(text); } catch { fail(); }
  if(!exact(envelope,['payload','signature'])) fail();
  const raw=b64(envelope.payload,4096), signature=b64(envelope.signature,88,64);
  try {
    const key=await crypto.subtle.importKey('raw',b64(c.publicKey,44,32),{name:'Ed25519'},false,['verify']);
    if(!await crypto.subtle.verify({name:'Ed25519'},key,signature,raw)) fail();
    p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  } catch { fail(); }
  challengeShape(p,c,clock());
  return Object.freeze(p);
}
// Shape/freshness screening only, not a cryptographic wallet verification.
// Keep the exact original private verifier wire format, no extra claims.
export function captureWalletProof(wallet,challenge,config,at=now()) {
  const c=captureConfig(config);
  challengeShape(challenge,c,at);
  const a=wallet?.account, ton=wallet?.connectItems?.tonProof, p=ton?.proof;
  if(!a || a.address!==challenge.wallet || a.chain!=='-239' || !p ||
    p.payload!==challenge.nonce || !Number.isSafeInteger(p.timestamp) ||
    p.timestamp<challenge.issuedAt || p.timestamp>at+5 || p.timestamp>=challenge.expiresAt ||
    p.domain?.value!==new URL(c.origin).hostname ||
    p.domain.lengthBytes!==enc.encode(p.domain.value).length ||
    typeof a.walletStateInit!=='string' || !a.walletStateInit || a.walletStateInit.length>100000) fail();
  b64(p.signature,88,64);
  const out={address:a.address,network:'-239',
    proof:{timestamp:p.timestamp,domain:{value:p.domain.value,lengthBytes:p.domain.lengthBytes},
    payload:p.payload,signature:p.signature,state_init:a.walletStateInit}};
  if(a.publicKey!==undefined) {
    if(!isHex64(a.publicKey)) fail();
    out.public_key=a.publicKey;
  }
  return out;
}
export function createMemoryStorage() {
  const items=new Map();
  return {setItem:async(k,v)=>{items.set(k,v)},getItem:async k=>items.get(k)??null,
    removeItem:async k=>{items.delete(k)},clear:()=>items.clear()};
}
// Page-lifetime guard only. Real single-use enforcement is the signed owner's
// executor attempt marker and nonce/transaction binding, NOT this in-memory UI.
export function createCaptureAttempt() {
  let state='ready';
  return Object.freeze({
    begin(){if(state!=='ready')fail();state='pending'},
    capture(){if(state!=='pending')fail();state='captured'},
    export(){if(state!=='captured')fail();state='closed'},
    close(){state='closed'},
    get state(){return state}
  });
}

export function headersFor(config){
  const c=captureConfig(config);
  const bridge='bridgeUrl' in c.walletSource?' '+httpsUrl(c.walletSource.bridgeUrl).origin:'';
  return [
    'Cache-Control: no-store, max-age=0',
    'Referrer-Policy: no-referrer',
    'X-Content-Type-Options: nosniff',
    'X-Frame-Options: DENY',
    'X-Robots-Tag: noindex, nofollow, noarchive',
    'Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()',
    "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'"+bridge+"; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; worker-src 'none'"
  ];
}
