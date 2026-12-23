import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

// Exercise the real #106 target, evidence and AAL2 checks. Substitute only
// the SDK and the generated TON dependency; no token, network or wallet use.
const adapter = new URL('./target-auth.mjs?capture-test',import.meta.url);
const evidence = new URL('./evidence.mjs?capture-test',import.meta.url);
const stub = 'data:text/javascript,' + encodeURIComponent(`
  export const state = {};
  export const createClient = (...args) => state.create(...args);
  export const verifyActivationTonProof = (...args) => state.proof(...args);
`);
const {state} = await import(stub);
const hooks = registerHooks({resolve(name,context,next) {
  if(context.parentURL === adapter.href && name === './evidence.mjs')
    return {url:evidence.href,shortCircuit:true};
  if((context.parentURL === adapter.href && name === '@supabase/supabase-js') ||
     (context.parentURL === evidence.href && name === './proof.generated.ts'))
    return {url:stub,shortCircuit:true};
  return next(name,context);
}});
let verify;
try { ({verifyTargetActivationEvidence:verify} = await import(adapter.href)); }
finally { hooks.deregister(); }

const origin = 'https://w04-staging-proof-capture.pages.dev';
const targetRef = 'a'.repeat(20);
const actor = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const wallet = '0:'+'b'.repeat(64);

export async function syntheticSnapshot(at,permitId,nonce,patch={}) {
  const intent = {scope:'W04_TARGET_ROOT_ACTIVATION',targetRef,origin,actor,sessionId,wallet,nonce,
    permitId,issuedAt:at-2,expiresAt:at+120};
  const claims = {sub:actor,session_id:sessionId,role:'authenticated',aal:'aal2',is_anonymous:false,
    exp:at+150,amr:[{method:'totp',timestamp:at-1}],...patch.claims};
  const user = {id:actor,is_anonymous:false,...patch.user};
  state.create = (url,key) => {
    assert.equal(url,'https://'+targetRef+'.supabase.co');
    assert.equal(key,'sb_publishable_fixture');
    return {auth:{
      getUser:async()=>({data:{user}}),getClaims:async()=>({data:{claims}}),dispose:async()=>{}
    }};
  };
  state.proof = async (_,domain) => {
    assert.equal(domain,new URL(origin).hostname);
    if(patch.invalidProof) throw Error('SYNTHETIC_PROOF_HOLD');
    return {address:wallet,walletVersion:'V4R2',payload:nonce,timestamp:at-1,...patch.proof};
  };
  const result = await verify({url:'https://'+targetRef+'.supabase.co',publishableKey:'sb_publishable_fixture',
    targetRef,origin,token:'inert',intent,proof:{},...patch.request});
  return {origin,targetRef,nonce,...result};
}

test('#106 adapter: synthetic snapshot contains no token or raw proof',async()=>{
  const snapshot = await syntheticSnapshot(Math.floor(Date.now()/1000),'1'.repeat(64),'2'.repeat(64));
  assert.equal(snapshot.claims.aal,'aal2');
  assert.equal(snapshot.evidence.actor,actor);
  assert.equal(snapshot.evidence.session_id,sessionId);
  assert.doesNotMatch(JSON.stringify(snapshot),/inert|publishable|token|signature/);
});

for(const [name,patch] of Object.entries({
  admin:{request:{origin:'https://w04-staging-admin.pages.dev'}},
  target:{request:{targetRef:'b'.repeat(20)}},
  url:{request:{url:'https://fixture.invalid'}},
  token:{request:{token:''}},user:{user:{id:sessionId}},anonymous:{user:{is_anonymous:true}},
  session:{claims:{session_id:actor}},mfa:{claims:{aal:'aal1'}},totp:{claims:{amr:[]}},
  expiry:{claims:{exp:1}},wallet:{proof:{address:'0:'+'c'.repeat(64)}},
  nonce:{proof:{payload:'f'.repeat(64)}},invalidProof:{invalidProof:true}
})) {
  test('#106 rejects '+name,async()=>{
    await assert.rejects(syntheticSnapshot(Math.floor(Date.now()/1000),'1'.repeat(64),'2'.repeat(64),patch),
      /W04_ACTIVATION_(TARGET|EVIDENCE)_HOLD/);
  });
}
