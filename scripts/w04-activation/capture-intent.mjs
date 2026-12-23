// Local review only. No CLI, Auth client, bearer token, signing, wallet call or
// execution path. The binding is a byte pin for comparison, never a runtime root.
import {createHash, createPublicKey, verify} from 'node:crypto';
import {captureConfig} from '../w04-proof-capture/contract.mjs';

const bindingDigest = '01026f5c7addd22039d2f3f5b6f2b632f624667f2a42b74358ae2c8d05ca6743';
const origin = 'https://w04-staging-proof-capture.pages.dev';
const hex = /^[0-9a-f]{64}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const pins = ['head','sourceManifestSha256','artifactSha256','reviewSha256','preimageSha256','permitId'];
const intentKeys = ['scope','targetRef','origin','actor','sessionId','wallet','nonce','permitId','issuedAt','expiresAt'];
const reviewKeys = ['scope',...pins,'targetSha256','origin','begin','end','recoveryValidUntil','intent'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const now = () => Math.floor(Date.now()/1000);
const valid = (re,s) => typeof s === 'string' && re.test(s);
const int = n => Number.isSafeInteger(n) && n > 0;
const fail = () => { throw Error('W04_CAPTURE_INTENT_HOLD'); };
const exact = (x,keys) => x !== null && typeof x === 'object' && !Array.isArray(x) &&
  Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x,k));

// Only bounded text crosses the boundary. All subsequent objects are private
// JSON snapshots. Reject duplicate keys and ambiguous encodings on the wire.
function parse(text, max, digest) {
  if(typeof text !== 'string' || !text || text.length > max) fail();
  if(digest !== undefined && (!valid(hex,digest) || sha(text) !== digest)) fail();
  const data = JSON.parse(text);
  if(digest !== bindingDigest && JSON.stringify(data) !== text) fail();
  return data;
}
function canonicalB64(s,max,size) {
  if(typeof s !== 'string' || !s || s.length > max) fail();
  const b = Buffer.from(s,'base64');
  if(b.toString('base64') !== s || (size !== undefined && b.length !== size)) fail();
  return b;
}
function signedBytes(envelope,key,max) {
  if(!exact(envelope,['payload','signature'])) fail();
  const bytes = canonicalB64(envelope.payload,max);
  const sig = canonicalB64(envelope.signature,88,64);
  if(!verify(null,bytes,key,sig)) fail();
  return bytes;
}

function bind(record,p) {
  if(record.binding !== 'OWNER_APPROVED_NON_RUNTIME_ONLY' || record.reviewOnly !== true ||
     record.runtimeEnabled !== false || record.executionAuthorized !== false || record.signingAuthorized !== false ||
     record.scope.allowedExecutions !== 0 || record.notBefore !== null || record.expiresAt !== null) fail();
  const c = captureConfig(record.publicFields);
  if(c.origin !== origin || record.scope.proofOrigin !== origin || c.targetSha256 !== record.scope.targetRefSha256 ||
     !exact(c.walletSource,['jsBridgeKey']) || c.walletSource.jsBridgeKey !== 'tonkeeper') fail();
  // The ten-file comparison digest in the historical record is not the
  // separately reviewed full source manifest carried by the offline ticket.
  if(!exact(p,[...pins,'tenSourceListSha256','origin','targetRef','nonce','claims','evidence']) ||
     p.head !== record.baseline.commit || p.tenSourceListSha256 !== record.baseline.tenSourceListSha256 ||
     p.sourceManifestSha256 === p.tenSourceListSha256 ||
     ![...pins.slice(1),'nonce'].every(k => valid(hex,p[k])) ||
     !valid(/^[a-z0-9]{20}$/,p.targetRef) || sha(p.targetRef) !== c.targetSha256) fail();
  if(p.origin !== origin) fail();
  const der = Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),canonicalB64(c.publicKey,44,32)]);
  if(sha(der) !== record.identity.spkiDerSha256) fail();
  return {key:createPublicKey({key:der,format:'der',type:'spki'}), target:c.targetSha256};
}

// Only compare the independently frozen output shape of #106 target-auth /
// prepareActivationEvidence. This cannot authenticate a user or a live session.
function checkSnapshot(p,at) {
  const {claims:c,evidence:e} = p;
  if(!exact(c,['sub','session_id','role','aal','is_anonymous','exp','amr']) ||
     !valid(uuid,c.sub) || !valid(uuid,c.session_id) || c.role !== 'authenticated' ||
     c.aal !== 'aal2' || c.is_anonymous !== false || !int(c.exp) || c.exp <= at ||
     !Array.isArray(c.amr) || c.amr.length !== 1 || !exact(c.amr[0],['method','timestamp'])) fail();
  const m = c.amr[0];
  if(m.method !== 'totp' || !int(m.timestamp) || m.timestamp < at-300 || m.timestamp > at+5) fail();
  if(!exact(e,['actor','session_id','wallet','wallet_version','permit_id','proof_at','issued_at','expires_at']) ||
     e.actor !== c.sub || e.session_id !== c.session_id || e.permit_id !== p.permitId ||
     !valid(/^0:[0-9a-f]{64}$/,e.wallet) || !['V1R1','V1R2','V1R3','V2R1','V2R2','V3R1','V3R2','V4R2','V5R1'].includes(e.wallet_version) ||
     ![e.proof_at,e.issued_at,e.expires_at].every(int) || e.proof_at < e.issued_at ||
     e.proof_at > at+5 || e.proof_at >= e.expires_at || e.issued_at > at ||
     e.expires_at <= at || e.expires_at-e.issued_at > 300) fail();
}

function reviewCaptureIntent(r,p,target,at) {
  if(!exact(r,reviewKeys) || r.scope !== 'W04_OFFLINE_CAPTURE_REVIEW_NOT_ACTIVATION' ||
     r.origin !== origin || r.targetSha256 !== target || !pins.every(k => r[k] === p[k]) ||
     ![r.begin,r.end,r.recoveryValidUntil].every(int) || r.begin > at || r.end <= at ||
     r.end-r.begin > 1800 || r.end > r.recoveryValidUntil) fail();
  const i = r.intent, e = p.evidence;
  if(!exact(i,intentKeys) || i.scope !== 'W04_TARGET_ROOT_ACTIVATION' ||
     i.targetRef !== p.targetRef || i.origin !== origin || i.actor !== e.actor ||
     i.sessionId !== e.session_id || i.wallet !== e.wallet || i.permitId !== p.permitId ||
     i.nonce !== p.nonce || i.issuedAt !== e.issued_at || i.expiresAt !== e.expires_at ||
     i.issuedAt < r.begin || i.expiresAt > r.end) fail();
  return Buffer.from(JSON.stringify({scope:'W04_TARGET_ROOT_ACTIVATION_CAPTURE',origin,
    targetSha256:target,permitId:i.permitId,nonce:i.nonce,wallet:i.wallet,
    issuedAt:i.issuedAt,expiresAt:i.expiresAt}));
}

// Local duplicate detection only. Never a durable consume record or execution lock.
const seenPermits = new Set(), seenNonces = new Set();

/** Trusted reviewer bootstrap ONLY, never expose to an applicant. Obtain the
 * snapshot digest out-of-band from the independent reviewer, not by hashing
 * applicant material. No fresh independent pin => do not start a review.
 * Only the returned one-attempt function accepts an untrusted request. */
export function createOfflineReview(bindingText, independentDigest, snapshotText) {
  try {
    if(arguments.length !== 3 || !valid(hex,independentDigest)) fail();
    const record = parse(bindingText,65536,bindingDigest);
    const p = parse(snapshotText,8192,independentDigest);
    const {key,target} = bind(record,p);
    const opened = now();
    checkSnapshot(p,opened);
    let attempted = false;
    return function review(requestText) {
      if(attempted) fail();
      attempted = true;
      try {
        if(arguments.length !== 1 || seenPermits.has(p.permitId) || seenNonces.has(p.nonce)) fail();
        const request = parse(requestText,16384);
        if(!exact(request,['envelope','projectionEnvelope'])) fail();
        const bytes = signedBytes(request.envelope,key,8192);
        const ticket = parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),8192);
        const at = now();
        if(at < opened) fail();
        checkSnapshot(p,at);
        const projection = reviewCaptureIntent(ticket,p,target,at);
        if(!signedBytes(request.projectionEnvelope,key,4096).equals(projection)) fail();
        const end = now();
        if(end < at) fail();
        checkSnapshot(p,end);
        seenPermits.add(p.permitId);
        seenNonces.add(p.nonce);
        return Object.freeze({status:'OFFLINE_REVIEW_ONLY',executionAuthorized:false,allowedExecutions:0});
      } catch { fail(); }
    };
  } catch { fail(); }
}
