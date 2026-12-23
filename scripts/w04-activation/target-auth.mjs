// Future private signed executor entry only; no standalone CLI/login or DB
// connection. The signed approved intent and actual approved target ref/origin
// must be verified by the existing permit wrapper BEFORE this is invoked.
import {createClient} from '@supabase/supabase-js';
import {w04ProofTarget} from '../../src/lib/w04-staging-target.mjs';
import {prepareActivationEvidence} from './evidence.mjs';
export async function verifyTargetActivationEvidence({url,publishableKey,targetRef,origin,token,intent,proof}){
 // The executor supplies the approved project independently of the signed intent.
 const target=w04ProofTarget({enabled:'true',projectRef:targetRef,url,expectedOrigin:intent?.origin,origin,key:publishableKey});
 if(!target||intent?.targetRef!==targetRef)throw Error('W04_ACTIVATION_TARGET_HOLD');
 // Reject redirects before the native token could leave its approved Auth endpoint.
 const authFetch=async(input,init)=>{
  const endpoint=new URL(input instanceof Request?input.url:input);
  if(endpoint.origin!==target.url||!endpoint.pathname.startsWith('/auth/v1/'))throw Error('W04_ACTIVATION_TARGET_HOLD');
  return fetch(input,{...init,redirect:'error'});
 };
 const client=createClient(target.url,target.key,{global:{fetch:authFetch},
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 try{return await prepareActivationEvidence({auth:client.auth,token,intent,proof})}
 finally{await client.auth.dispose()}
}
