// Only a signed Mini App identity may reach this scoped, read-only RPC.
export async function assetManagement(body,identity,{rpc,now}){
 const session=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(body.initData))),b=>b.toString(16).padStart(2,"0")).join("");
 if(identity.expiresAt<=now())return {status:401,body:{error:"identity"}};
 const r=await rpc({p_id:identity.id,p_session:session,p_expires:identity.expiresAt});
 if(identity.expiresAt<=now())return {status:401,body:{error:"identity"}};
 if(r?.disabled===true)return {status:503,body:{error:"assets_disabled"}};
 if(r?.denied===true)return {status:403,body:{error:"page_disabled"}};
 if(r?.limited===true)return {status:429,body:{error:"rate"}};
 const fail={status:503,body:{error:"unavailable"}};
 if(r?.ready!==true||!["verify","link","ready"].includes(r.state))return fail;
 const projected={assetManagement:true,state:r.state,expiresAt:identity.expiresAt};
 if(r.state!=="ready")return {status:200,body:projected};
 if(!Number.isSafeInteger(r.proofExpiresAt)||r.proofExpiresAt<=now()||r.proofExpiresAt>identity.expiresAt||
 typeof r.importAllowed!=="boolean"||typeof r.moreAssets!=="boolean"||typeof r.moreAccounts!=="boolean"||
 !Array.isArray(r.accounts)||r.accounts.length<1||r.accounts.length>50||!Array.isArray(r.assets)||r.assets.length>200)return fail;
 const s=(x,n)=>x===null||typeof x==="string"&&x.length<=n;
 const keys=new Set();
 const accounts=r.accounts.map(a=>{
  if(!a||!Number.isSafeInteger(a.key)||a.key<1||a.key>50||keys.has(a.key)||typeof a.current!=="boolean"||!s(a.username,64)||!s(a.name,100))throw Error("account");
  keys.add(a.key);return {key:a.key,current:a.current,username:a.username,name:a.name};
 });
 if(accounts.filter(a=>a.current).length!==1)return fail;
 const assets=r.assets.map(a=>{
  if(!a||!keys.has(a.key)||typeof a.name!=="string"||!/^@[A-Za-z0-9_]{1,64}$/.test(a.name)||!["channel","supergroup"].includes(a.category)||
  typeof a.status!=="string"||a.status.length>40||!(a.priceNano===null||typeof a.priceNano==="string"&&/^\d{1,40}$/.test(a.priceNano)))throw Error("asset");
  return {key:a.key,name:a.name,category:a.category,status:a.status,priceNano:a.priceNano};
 });
 return {status:200,body:{...projected,proofExpiresAt:r.proofExpiresAt,importAllowed:r.importAllowed,moreAssets:r.moreAssets,moreAccounts:r.moreAccounts,accounts,assets}};
}
