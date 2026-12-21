// Offline preparation boundary. This module NEVER issues an activation permit,
// performs Auth, writes the database, reads private signing keys or deploys.
// The future reviewed owner-local executor must first verify its independent
// signed release permit, native identity, current preimage and one-attempt lock.
import {createHash, createPublicKey, verify} from 'node:crypto';
import {captureConfig} from '../w04-proof-capture/contract.mjs';

export const CAPTURE_ORIGIN = 'https://w04-staging-proof-capture.pages.dev';
const hex64 = /^[0-9a-f]{64}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const intentKeys = ['scope','targetRef','origin','actor','sessionId','wallet','nonce','permitId','issuedAt','expiresAt'];
const reviewKeys = ['scope','head','sourceManifestSha256','artifactSha256','reviewSha256','preimageSha256',
  'permitId','targetSha256','origin','begin','end','recoveryValidUntil','intent'];
const fail=()=>{throw Error('W04_CAPTURE_INTENT_HOLD')};
const exact=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(x))&&Reflect.ownKeys(x).length===keys.length&&
  keys.every(k=>Object.hasOwn(x,k));
const sha=b=>createHash('sha256').update(b).digest('hex');
function canonicalB64(s,max,size){
  if(typeof s!=='string'||!s||s.length>max||!/^[A-Za-z0-9+/]+={0,2}$/.test(s))fail();
  const b=Buffer.from(s,'base64');if(b.toString('base64')!==s||(size!==undefined&&b.length!==size))fail();return b;
}
function signatureKey(config){
  const c=captureConfig(config);
  if(c.origin!==CAPTURE_ORIGIN||!exact(c.walletSource,['jsBridgeKey'])||c.walletSource.jsBridgeKey!=='tonkeeper')fail();
  // RFC 8410 Ed25519 SPKI wrapper around the exact capture public key.
  return createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),canonicalB64(c.publicKey,44,32)]),format:'der',type:'spki'});
}
function signedBytes(envelope,config,max=8192){
  if(!exact(envelope,['payload','signature']))fail();
  const bytes=canonicalB64(envelope.payload,max),sig=canonicalB64(envelope.signature,88,64);
  if(!verify(null,bytes,signatureKey(config),sig))fail();
  return bytes;
}
const parse=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
const int=n=>Number.isSafeInteger(n)&&n>0;

/** Narrow synthetic/offline review envelope, deliberately distinct from the
 * actual W04 release permit. All approval/preimage/artifact hashes are supplied
 * from the independently pinned review context, not copied from a ticket.
 * A successful result is not executable authorization. */
export function reviewCaptureIntent({config,expected,envelope,at}){
  try{
    const c=captureConfig(config);signatureKey(c);
    if(!int(at)||!exact(expected,['head','sourceManifestSha256','artifactSha256','reviewSha256','preimageSha256','permitId','actor','sessionId','wallet'])||
       typeof expected.head!=='string'||!/^[0-9a-f]{40}$/.test(expected.head)||
       !['sourceManifestSha256','artifactSha256','reviewSha256','preimageSha256','permitId'].every(k=>typeof expected[k]==='string'&&hex64.test(expected[k]))||
       typeof expected.actor!=='string'||!uuid.test(expected.actor)||typeof expected.sessionId!=='string'||!uuid.test(expected.sessionId)||typeof expected.wallet!=='string'||!/^0:[0-9a-f]{64}$/.test(expected.wallet))fail();
    const r=parse(signedBytes(envelope,c));
    if(!exact(r,reviewKeys)||r.scope!=='W04_OFFLINE_CAPTURE_REVIEW_NOT_ACTIVATION'||
       r.origin!==c.origin||r.targetSha256!==c.targetSha256||
       !['head','sourceManifestSha256','artifactSha256','reviewSha256','preimageSha256','permitId'].every(k=>r[k]===expected[k])||
       ![r.begin,r.end,r.recoveryValidUntil].every(int)||r.begin>at||r.end<=at||r.end-r.begin>1800||r.end>r.recoveryValidUntil)fail();
    const i=r.intent;
    if(!exact(i,intentKeys)||i.scope!=='W04_TARGET_ROOT_ACTIVATION'||typeof i.targetRef!=='string'||!/^[a-z0-9]{20}$/.test(i.targetRef)||
       sha(i.targetRef)!==c.targetSha256||i.origin!==c.origin||i.actor!==expected.actor||i.sessionId!==expected.sessionId||
       i.wallet!==expected.wallet||i.permitId!==r.permitId||typeof i.nonce!=='string'||!hex64.test(i.nonce)||
       ![i.issuedAt,i.expiresAt].every(int)||i.issuedAt<r.begin||i.issuedAt>at||i.expiresAt<=at||
       i.expiresAt-i.issuedAt<1||i.expiresAt-i.issuedAt>300||i.expiresAt>r.end)fail();
    // The exact eight-field projection contains no actor/session/native token.
    const projection=Object.freeze({scope:'W04_TARGET_ROOT_ACTIVATION_CAPTURE',origin:c.origin,targetSha256:c.targetSha256,
      permitId:i.permitId,nonce:i.nonce,wallet:i.wallet,issuedAt:i.issuedAt,expiresAt:i.expiresAt});
    const bytes=Buffer.from(JSON.stringify(projection),'utf8');
    return Object.freeze({status:'OFFLINE_REVIEW_ONLY',projectionPayload:bytes.toString('base64'),projectionSha256:sha(bytes),
      intent:Object.freeze({...i})});
  }catch{fail()}
}

/** Independently check detached projection signature from the SAME pinned
 * signer. No private key or signing callback is accepted here. The ticket and
 * binding are rechecked on each call, including expiry. Returns only the exact
 * capture wire format. Use with synthetic review only; never upload it. */
export function reviewDetachedProjection({config,expected,envelope,projectionEnvelope,at}){
  try{
    const review=reviewCaptureIntent({config,expected,envelope,at});
    const bytes=signedBytes(projectionEnvelope,config,4096);
    if(bytes.toString('base64')!==review.projectionPayload||sha(bytes)!==review.projectionSha256)fail();
    return Object.freeze({payload:projectionEnvelope.payload,signature:projectionEnvelope.signature});
  }catch{fail()}
}

// Actual local execution/COMMIT, on-disk single-attempt lease, real issuer and
// native Auth checks intentionally remain in the separately approved release
// wrapper. A review ticket is NOT a replacement for that wrapper or evidence.
