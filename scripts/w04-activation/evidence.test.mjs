import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {beginCell,storeStateInit} from '@ton/core';
import {keyPairFromSeed,sign} from '@ton/crypto';
import {WalletContractV4} from '@ton/ton/dist/wallets/WalletContractV4.js';
import {prepareActivationEvidence} from './evidence.mjs';
const now=()=>Math.floor(Date.now()/1000);
function fixture(){
 const kp=keyPairFromSeed(randomBytes(32)),wallet=WalletContractV4.create({workchain:0,publicKey:kp.publicKey});
 const at=now(),actor='11111111-1111-4111-8111-111111111111',sid='22222222-2222-4222-8222-222222222222';
 const intent={scope:'W04_TARGET_ROOT_ACTIVATION',targetRef:'a'.repeat(20),origin:'https://w04-fixture.invalid',
  actor,sessionId:sid,wallet:wallet.address.toRawString(),nonce:'b'.repeat(64),permitId:'c'.repeat(64),issuedAt:at-3,expiresAt:at+200};
 const claims={sub:actor,session_id:sid,role:'authenticated',aal:'aal2',is_anonymous:false,exp:at+300,amr:[{method:'totp',timestamp:at-2}]};
 const user={id:actor,is_anonymous:false};
 const auth={getUser:async()=>({data:{user},error:null}),getClaims:async()=>({data:{claims},error:null})};
 const domain=Buffer.from('w04-fixture.invalid'),wc=Buffer.alloc(4),len=Buffer.alloc(4),ts=Buffer.alloc(8);
 len.writeUInt32LE(domain.length);ts.writeBigUInt64LE(BigInt(at));
 const sha=b=>createHash('sha256').update(b).digest(),msg=Buffer.concat([Buffer.from('ton-proof-item-v2/'),wc,wallet.address.hash,len,domain,ts,Buffer.from(intent.nonce)]);
 const digest=sha(Buffer.concat([Buffer.from([255,255]),Buffer.from('ton-connect'),sha(msg)]));
 const proof={address:intent.wallet,network:'-239',proof:{timestamp:at,domain:{value:'w04-fixture.invalid',lengthBytes:domain.length},payload:intent.nonce,
 signature:sign(digest,kp.secretKey).toString('base64'),state_init:beginCell().store(storeStateInit(wallet.init)).endCell().toBoc().toString('base64')}};
 return {args:{intent,auth,token:'synthetic-verified-token',proof},claims,user};
}
test('real V4R2 TON Connect signature + fresh native AAL2/TOTP + exact one-intent binding',async()=>{
 const {args}=fixture();const result=await prepareActivationEvidence(args);
 assert.equal(result.evidence.wallet,args.intent.wallet);
 assert.equal(result.evidence.actor,args.intent.actor);
 assert.equal(result.evidence.session_id,args.intent.sessionId);
 assert.equal(result.evidence.wallet_version,'V4R2');
 assert.equal(result.claims.aal,'aal2');
 assert.ok(!JSON.stringify(Object.keys(result.evidence)).includes('signature'));
});
test('wrong/expired native claims, actor/session and same-account token drift HOLD',async()=>{
 for(const change of [f=>f.claims.aal='aal1',f=>f.claims.amr=[],f=>f.claims.amr[0].timestamp=now()-301,f=>f.claims.exp=now()-1,f=>f.claims.session_id='33333333-3333-4333-8333-333333333333',f=>f.claims.sub='33333333-3333-4333-8333-333333333333',f=>f.user.is_anonymous=true]){
  const f=fixture();change(f);await assert.rejects(()=>prepareActivationEvidence(f.args),/EVIDENCE_HOLD/);
 }
});
test('genuine verifier refuses wrong signature, replay nonce, domain/network, wallet and expiry',async()=>{
 for(const change of [f=>f.args.proof.proof.signature=Buffer.alloc(64).toString('base64'),f=>f.args.proof.proof.state_init='bad',f=>f.args.intent.nonce='d'.repeat(64),f=>f.args.proof.network='-3',f=>f.args.intent.origin='https://freegment.com',f=>f.args.intent.origin='https://other.invalid',f=>f.args.intent.wallet='0:'+'4'.repeat(64),f=>f.args.intent.expiresAt=now()-1,f=>f.args.intent.issuedAt=now()-1000]){
  const f=fixture();change(f);await assert.rejects(()=>prepareActivationEvidence(f.args),/EVIDENCE_HOLD/);
 }
});
test('actual Auth composition refuses wrong project, production origin and secret key before any connection',async()=>{
 const {verifyTargetActivationEvidence}=await import('./target-auth.mjs');
 const {args}=fixture(),ref=args.intent.targetRef,origin=args.intent.origin;
 const cfg={url:'https://'+ref+'.supabase.co',publishableKey:'sb_publishable_fixture',targetRef:ref,origin,token:'synthetic',intent:args.intent,proof:args.proof};
 for(const patch of [{url:'https://'+'b'.repeat(20)+'.supabase.co'},{targetRef:'b'.repeat(20)},{origin:'https://freegment.com'},{publishableKey:'sb_secret_fixture'}]){
  await assert.rejects(()=>verifyTargetActivationEvidence({...cfg,...patch}),/TARGET_HOLD/);
 }
});
