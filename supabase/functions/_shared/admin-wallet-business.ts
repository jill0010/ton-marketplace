// A verified user JWT must be passed unchanged. Never use a service token
// or client-provided wallet/actor as authority for this check.
export async function legacyWalletAdmission(url:string,token:string,sensitive:boolean):Promise<boolean>{
 try{
  const key=Deno.env.get("SUPABASE_ANON_KEY")??JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")??"{}").default;
  if(!key||!token)return false;
  const r=await fetch(url+"/rest/v1/rpc/v4_ops_legacy_wallet_admission",{method:"POST",redirect:"error",headers:{apikey:key,authorization:"Bearer "+token.replace(/^Bearer /i,""),"content-type":"application/json"},body:JSON.stringify({p_sensitive:sensitive}),signal:AbortSignal.timeout(10000)});
  return r.ok&&await r.json()===true;
 }catch{return false}
}

// Require a live native session or a server-verified scoped wallet session.
// RPC performs the root check; never infer authority from a decoded client token.
export async function legacyRootAccess(url:string,token:string,sensitive:boolean):Promise<boolean>{
 try{
  const key=Deno.env.get("SUPABASE_ANON_KEY")??JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")??"{}").default;
  if(!key||!token)return false;
  const r=await fetch(url+"/rest/v1/rpc/v4_ops_legacy_root_access",{method:"POST",redirect:"error",headers:{apikey:key,authorization:"Bearer "+token.replace(/^Bearer /i,""),"content-type":"application/json"},body:JSON.stringify({p_sensitive:sensitive}),signal:AbortSignal.timeout(10000)});
  return r.ok&&await r.json()===true;
 }catch{return false}
}
