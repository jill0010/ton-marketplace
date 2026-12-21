// Future private signed executor entry only; no standalone CLI/login or DB
// connection. The signed approved intent and actual approved target ref/origin
// must be verified by the existing permit wrapper BEFORE this is invoked.
import {createClient} from '@supabase/supabase-js';
import {w04StagingTarget} from '../../src/lib/w04-staging-target.mjs';
import {prepareActivationEvidence} from './evidence.mjs';
export async function verifyTargetActivationEvidence({url,publishableKey,targetRef,origin,token,intent,proof}){
 const target=w04StagingTarget({enabled:'true',projectRef:targetRef,url,expectedOrigin:origin,origin,key:publishableKey});
 if(!target||intent?.targetRef!==targetRef||intent?.origin!==origin)throw Error('W04_ACTIVATION_TARGET_HOLD');
 const client=createClient(target.url,target.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 try{return await prepareActivationEvidence({auth:client.auth,token,intent,proof})}
 finally{await client.auth.dispose()}
}
