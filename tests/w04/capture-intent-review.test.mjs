import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';
import {createOfflineReview} from '../../scripts/w04-activation/capture-intent.mjs';
import {syntheticSnapshot} from '../../scripts/w04-activation/capture-intent-evidence.test.mjs';

const h = b => createHash('sha256').update(b).digest('hex');
const json = JSON.stringify;
const origin = 'https://w04-staging-proof-capture.pages.dev';
const target = h('a'.repeat(20));
const raw = Buffer.alloc(32,7); // inert public test bytes
const head = 'a'.repeat(40), sourceManifestSha256 = h('manifest'), tenSourceListSha256 = h('ten files');
const record = {
  binding:'OWNER_APPROVED_NON_RUNTIME_ONLY', reviewOnly:true, runtimeEnabled:false,
  executionAuthorized:false, signingAuthorized:false, notBefore:null, expiresAt:null,
  scope:{allowedExecutions:0,proofOrigin:origin,targetRefSha256:target},
  publicFields:{origin,targetSha256:target,publicKey:raw.toString('base64'),walletSource:{jsBridgeKey:'tonkeeper'}},
  baseline:{commit:head,tenSourceListSha256},
  identity:{spkiDerSha256:h(Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),raw]))}
};
const binding = json(record);
const hold = fn => assert.throws(fn,{message:'W04_CAPTURE_INTENT_HOLD'});

// A virtual, test-only module with exactly one pin replaced. The unmodified
// import above must always reject these fixtures. No key generation or signing.
// Use real node:crypto for signature rejection. For post-verification control
// flow only, use a second virtual import with an explicit verification double.
async function isolated(label,doc,double) {
  const url = new URL('../../scripts/w04-activation/capture-intent.mjs?'+label,import.meta.url).href;
  const stub = 'data:text/javascript,'+encodeURIComponent(`
    export {createHash,createPublicKey} from 'node:crypto';

    export function verify(alg,bytes,key,sig) {

      return key.asymmetricKeyType==='ed25519' && alg===null && bytes.length>0 && sig.equals(Buffer.alloc(64,1));
    }
  `);
  const hooks = registerHooks({
    resolve(name,ctx,next) {
      if(double && ctx.parentURL === url && name === 'node:crypto') return {url:stub,shortCircuit:true};
      return next(name,ctx);
    },
    load(name,ctx,next) {
      const result = next(name,ctx);
      if(name !== url) return result;
      const pin = '01026f5c7addd22039d2f3f5b6f2b632f624667f2a42b74358ae2c8d05ca6743';
      const source = result.source.toString();
      assert.equal(source.split(pin).length,2);
      return {...result,source:source.replace(pin,h(doc))};
    }
  });
  try { return (await import(url)).createOfflineReview; }
  finally { hooks.deregister(); }
}
const actualCrypto = await isolated('negative',binding,false);
const simulate = await isolated('flow',binding,true);
const envelope = value => ({payload:Buffer.from(json(value)).toString('base64'),
  signature:Buffer.alloc(64,1).toString('base64')});
async function fixture(label) {
  const at = Math.floor(Date.now()/1000);
  const pins = {head,sourceManifestSha256,artifactSha256:h('artifact'),reviewSha256:h('review'),
    preimageSha256:h('preimage'),permitId:h('permit'+label)};
  const p = {...pins,tenSourceListSha256,...structuredClone(await syntheticSnapshot(at,pins.permitId,h('nonce'+label)))};
  const e = p.evidence;
  const intent = {scope:'W04_TARGET_ROOT_ACTIVATION',targetRef:p.targetRef,origin,actor:e.actor,
    sessionId:e.session_id,wallet:e.wallet,nonce:p.nonce,permitId:p.permitId,issuedAt:e.issued_at,expiresAt:e.expires_at};
  const ticket = {scope:'W04_OFFLINE_CAPTURE_REVIEW_NOT_ACTIVATION',...pins,targetSha256:target,origin,
    begin:at-5,end:at+900,recoveryValidUntil:at+1000,intent};
  const projection = {scope:'W04_TARGET_ROOT_ACTIVATION_CAPTURE',origin,targetSha256:target,permitId:p.permitId,
    nonce:p.nonce,wallet:e.wallet,issuedAt:e.issued_at,expiresAt:e.expires_at};
  const digest = h(json(p));
  const open = (factory=simulate) => factory(binding,digest,json(p));
  const request = () => ({envelope:envelope(ticket),projectionEnvelope:envelope(projection)});
  return {p,ticket,projection,open,request,wire:()=>json(request()),at};
}

test('unmodified module rejects synthetic binding, application fields and missing pins',async()=>{
  const f = await fixture('binding');
  hold(()=>f.open(createOfflineReview));
  hold(()=>createOfflineReview(binding));
  hold(()=>createOfflineReview(json(record.publicFields),h(json(f.p)),json(f.p)));
  hold(()=>simulate(binding,undefined,json(f.p)));
  hold(()=>simulate(binding,h(json(f.p)),undefined));
  hold(()=>simulate(binding+' ',h(json(f.p)),json(f.p)));
  f.p.reviewSha256 = f.ticket.reviewSha256 = h('self-report');
  hold(()=>f.open());
});

test('real Ed25519 verifier rejects dummy signature under synthetic pin',async()=>{
  const f = await fixture('bad-signature');
  const review = f.open(actualCrypto);
  hold(()=>review(f.wire()));
  hold(()=>review(f.wire()));
});

for(const field of ['runtimeEnabled','signingAuthorized','executionAuthorized','reviewOnly','allowedExecutions']) {
  test('even separately pinned altered policy rejects '+field,async()=>{
    const r = structuredClone(record);
    if(field === 'allowedExecutions') r.scope.allowedExecutions = 1;
    else r[field] = !r[field];
    const factory = await isolated(field,json(r),false);
    const {p} = await fixture(field);
    hold(()=>factory(json(r),h(json(p)),json(p)));
  });
}

for(const [name,change] of Object.entries({
  identity:p=>delete p.claims, session:p=>delete p.claims.session_id, evidence:p=>delete p.evidence,
  anonymous:p=>p.claims.is_anonymous=true, stale:p=>p.claims.exp=1, mfa:p=>p.claims.aal='aal1',
  totp:p=>p.claims.amr[0].timestamp=1, mismatch:p=>p.evidence.session_id=p.claims.sub,
  expired:p=>p.evidence.expires_at=1, window:p=>p.evidence.expires_at=p.evidence.issued_at+301,
  origin:p=>p.origin='https://w04-staging-admin.pages.dev', ref:p=>p.targetRef='b'.repeat(20),
  head:p=>p.head='b'.repeat(40), sources:p=>p.tenSourceListSha256=h('changed'),
  substitution:p=>p.sourceManifestSha256=p.tenSourceListSha256, extra:p=>p.token='inert'
})) {
  test('pinned context rejected: '+name,async()=>{
    const {p} = await fixture(name);
    change(p);
    hold(()=>actualCrypto(binding,h(json(p)),json(p)));
  });
}

for(const [name,change] of Object.entries({
  ...Object.fromEntries(['head','sourceManifestSha256','artifactSha256','reviewSha256','preimageSha256',
    'permitId','targetSha256'].map(k=>[k,t=>t[k]=k==='head'?'b'.repeat(40):h('different')])),
  purpose:t=>t.scope='W04-TARGET-BOUND-ROOT-BACKEND-ACTIVATION-ONE', ref:t=>t.intent.targetRef='b'.repeat(20),
  origin:t=>t.origin=origin+'.invalid', innerOrigin:t=>t.intent.origin='https://w04-staging-admin.pages.dev',
  actor:t=>t.intent.actor=t.intent.sessionId, session:t=>delete t.intent.sessionId,
  nonce:t=>t.intent.nonce=h('other'), wallet:t=>t.intent.wallet='0:'+'c'.repeat(64),
  expiry:t=>t.end=t.begin+1, future:t=>t.begin=t.end-1, recovery:t=>t.recoveryValidUntil=t.end-1,
  window:t=>{t.end=t.begin+1801;t.recoveryValidUntil=t.end;}, staleIntent:t=>t.intent.expiresAt=t.begin,
  injection:t=>t.config=record.publicFields
})) {
  test('simulated verification still rejects ticket: '+name,async()=>{
    const f = await fixture(name);
    const review = f.open();
    change(f.ticket);
    hold(()=>review(f.wire()));
  });
}

test('simulated verification rejects detached mismatch, missing/bad signature, extra inputs and retries',async()=>{
  const f = await fixture('projection');
  const wire = f.wire();
  for(const change of [r=>delete r.projectionEnvelope,r=>r.projectionEnvelope.signature=Buffer.alloc(64).toString('base64'),
    r=>r.projectionEnvelope=envelope({...f.projection,nonce:h('other')}),r=>r.at=1,
    r=>r.envelope.payload+='=',r=>r.envelope.signature='',r=>r.config=record.publicFields]) {
    const review = f.open(), request = f.request();
    change(request);
    hold(()=>review(json(request)));
    hold(()=>review(wire));
  }
  hold(()=>f.open()(wire,record));
  hold(()=>f.open()(wire.replace('{','{"envelope":null,')));
});

test('simulated verification checks time again after bootstrap',async t=>{
  const f = await fixture('clock');
  const review = f.open();
  t.mock.method(Date,'now',()=>f.p.evidence.expires_at*1000);
  hold(()=>review(f.wire()));
});

test('simulated success returns no material; only local duplicates are detected',async()=>{
  const f = await fixture('once');
  const review = f.open(), another = f.open();
  const result = review(f.wire());
  assert.deepEqual(result,{status:'OFFLINE_REVIEW_ONLY',executionAuthorized:false,allowedExecutions:0});
  assert.ok(Object.isFrozen(result));
  hold(()=>review(f.wire()));
  hold(()=>another(f.wire()));
  for(const same of ['nonce','permitId']) {
    const g = await fixture('repeat-'+same);
    g.p[same] = g.ticket.intent[same] = g.projection[same] = f.p[same];
    if(same==='permitId') g.ticket.permitId = g.p.evidence.permit_id = f.p.permitId;
    const fresh = simulate(binding,h(json(g.p)),json(g.p));
    hold(()=>fresh(g.wire()));
  }
});

test('simulated verification rejects a clock rollback or expiry at the final check',async t=>{
  const f = await fixture('deadline');
  const first = f.open(), second = f.open();
  const clock = t.mock.method(Date,'now',()=>(f.at-10)*1000);
  hold(()=>first(f.wire()));
  clock.mock.mockImplementation(()=>f.p.evidence.expires_at*1000);
  clock.mock.mockImplementationOnce(()=>f.at*1000);
  hold(()=>second(f.wire()));
});
