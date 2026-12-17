// Review-only server callback orchestration. No live OAuth requests or listener.
// Ports are trusted adapters, not browser-supplied claims.
type Scope={p_actor:string;p_session:string};
type Rpc=(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
type Ports={
 scope:()=>Promise<Scope|null>;
 rpc:Rpc;
 // Must exchange code with the pinned Telegram endpoint and PKCE verifier, then
 // verify issuer, audience, signature, expiration and nonce against trusted JWKS.
 exchangeAndVerify:(code:string,verifier:string,nonce:string)=>Promise<Record<string,unknown>|null>;
 allowedIds:ReadonlySet<string>;
};
const format=/^[A-Za-z0-9_-]{43}$/;
export async function finishCandidateOAuth(body:unknown,p:Ports):Promise<boolean>{
 try{
  if(!body||typeof body!=="object"||Array.isArray(body))return false;
  const b=body as Record<string,unknown>;
  if(Object.keys(b).length!==2||typeof b.state!=="string"||!format.test(b.state)||typeof b.code!=="string"||!b.code||b.code.length>4096)return false;
  const scope=await p.scope();if(!scope)return false;
  const claim=await p.rpc("v4_telegram_login_claim",{...scope,p_state:b.state});
  if(claim.error||!Array.isArray(claim.data)||claim.data.length!==1)return false;
  const c=claim.data[0];
  if(!c||typeof c.verifier!=="string"||!format.test(c.verifier)||typeof c.nonce!=="string"||!format.test(c.nonce))return false;
  const claims=await p.exchangeAndVerify(b.code,c.verifier,c.nonce);
  if(!claims||claims.nonce!==c.nonce||typeof claims.sub!=="string"||!claims.sub||claims.sub.length>128)return false;
  const id=typeof claims.id==="string"?claims.id:typeof claims.id==="number"&&Number.isSafeInteger(claims.id)?String(claims.id):"";
  if(!/^[1-9][0-9]{0,19}$/.test(id)||!p.allowedIds.has(id))return false;
  const again=await p.scope();if(!again||again.p_actor!==scope.p_actor||again.p_session!==scope.p_session)return false;
  // Omit optional profile data here. Do not log provider responses.
  const r=await p.rpc("r5_oauth_finish_profile",{...scope,p_state:b.state,p_id:id,p_subject:claims.sub,p_username:null,p_name:null,p_picture:null});
  return !r.error&&r.data===true;
 }catch{return false}
}
