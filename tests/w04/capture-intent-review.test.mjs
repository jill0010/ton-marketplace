import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {CAPTURE_ORIGIN,reviewCaptureIntent,reviewDetachedProjection} from '../../scripts/w04-activation/capture-intent.mjs';
import {verifyChallenge} from '../../scripts/w04-proof-capture/contract.mjs';

const h=s=>createHash('sha256').update(s).digest('hex');
function fixture(){
  const signer=generateKeyPairSync('ed25519'); // synthetic, never saved/issued
  const cfg={origin:CAPTURE_ORIGIN,targetSha256:h('a'.repeat(20)),publicKey:signer.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64'),walletSource:{jsBridgeKey:'tonkeeper'}};
  const at=1000000,expected={head:'a'.repeat(40),sourceManifestSha256:h('source'),artifactSha256:h('artifact'),reviewSha256:h('review'),preimageSha256:h('preimage'),permitId:h('permit'),actor:'11111111-1111-4111-8111-111111111111',sessionId:'22222222-2222-4222-8222-222222222222',wallet:'0:'+'b'.repeat(64)};
  const ticket={scope:'W04_OFFLINE_CAPTURE_REVIEW_NOT_ACTIVATION',head:expected.head,sourceManifestSha256:expected.sourceManifestSha256,artifactSha256:expected.artifactSha256,reviewSha256:expected.reviewSha256,preimageSha256:expected.preimageSha256,permitId:expected.permitId,targetSha256:cfg.targetSha256,origin:cfg.origin,begin:at-3,end:at+900,recoveryValidUntil:at+1000,intent:{scope:'W04_TARGET_ROOT_ACTIVATION',targetRef:'a'.repeat(20),origin:cfg.origin,actor:expected.actor,sessionId:expected.sessionId,wallet:expected.wallet,nonce:h('nonce'),permitId:expected.permitId,issuedAt:at-1,expiresAt:at+200}};
  const envelope=b=>({payload:b.toString('base64'),signature:sign(null,b,signer.privateKey).toString('base64')});
  return {cfg,expected,at,ticket,envelope,args:()=>({config:cfg,expected,envelope:envelope(Buffer.from(JSON.stringify(ticket))),at})};
}
test('fixed real-origin but synthetic signed review derives exact eight fields, accepted by existing capture validator',async()=>{
  const f=fixture(),args=f.args(),result=reviewCaptureIntent(args);
  assert.equal(result.status,'OFFLINE_REVIEW_ONLY');
  const p=JSON.parse(Buffer.from(result.projectionPayload,'base64'));
  assert.deepEqual(Object.keys(p),['scope','origin','targetSha256','permitId','nonce','wallet','issuedAt','expiresAt']);
  assert.equal(p.origin,CAPTURE_ORIGIN);assert.ok(!('actor' in p)&&!('sessionId' in p));
  const envelope=f.envelope(Buffer.from(result.projectionPayload,'base64'));
  const sealed=reviewDetachedProjection({...args,projectionEnvelope:envelope});
  assert.deepEqual(await verifyChallenge(JSON.stringify(sealed),f.cfg,CAPTURE_ORIGIN,true,()=>f.at),p);
});
test('validly signed wrong scope, target, origin, preimage, artifact, candidate, identity, nonce and clocks still HOLD',()=>{
  for(const change of [t=>t.scope='W04-TARGET-BOUND-ROOT-BACKEND-ACTIVATION-ONE',t=>t.targetSha256=h('wrong'),t=>t.origin='https://freegment.com',t=>t.preimageSha256=h('wrong'),t=>t.artifactSha256=h('wrong'),t=>t.head='f'.repeat(40),t=>t.intent.actor='33333333-3333-4333-8333-333333333333',t=>t.intent.sessionId='33333333-3333-4333-8333-333333333333',t=>t.intent.wallet='0:'+'c'.repeat(64),t=>t.intent.nonce='bad',t=>t.intent.targetRef='b'.repeat(20),t=>t.end=t.begin+1801,t=>t.recoveryValidUntil=t.end-1,t=>t.intent.expiresAt=t.intent.issuedAt+301,t=>t.intent.expiresAt=t.intent.issuedAt,t=>t.intent.issuedAt=t.begin-1,t=>t.extra=true]){
    const f=fixture();change(f.ticket);assert.throws(()=>reviewCaptureIntent(f.args()),/INTENT_HOLD/);
  }
});
test('untrusted signature, noncanonical envelope, wrong bridge, expired ticket and mismatched detached projection HOLD',()=>{
  const f=fixture(),args=f.args(),result=reviewCaptureIntent(args),p=f.envelope(Buffer.from(result.projectionPayload,'base64'));
  assert.throws(()=>reviewCaptureIntent({...args,envelope:{...args.envelope,signature:Buffer.alloc(64).toString('base64')}}),/INTENT_HOLD/);
  assert.throws(()=>reviewCaptureIntent({...args,envelope:{...args.envelope,extra:true}}),/INTENT_HOLD/);
  assert.throws(()=>reviewCaptureIntent({...args,config:{...f.cfg,walletSource:{jsBridgeKey:'mytonwallet'}}}),/INTENT_HOLD/);
  assert.throws(()=>reviewCaptureIntent({...args,config:{...f.cfg,origin:'https://other.pages.dev'}}),/INTENT_HOLD/);
  const altered=JSON.parse(Buffer.from(p.payload,'base64'));altered.nonce=h('different');
  assert.throws(()=>reviewDetachedProjection({...args,projectionEnvelope:f.envelope(Buffer.from(JSON.stringify(altered)))}),/INTENT_HOLD/);
  assert.throws(()=>reviewDetachedProjection({...args,projectionEnvelope:p,at:f.ticket.intent.expiresAt}),/INTENT_HOLD/);
  const wrong=fixture();assert.throws(()=>reviewDetachedProjection({...args,projectionEnvelope:wrong.envelope(Buffer.from(p.payload,'base64'))}),/INTENT_HOLD/);
});
