// Shared S09 Mainnet preflight: exact Marketplace order -> Vault lookup.
// An RPC getter is NOT an authenticated Masterchain finality proof, and this
// function never authorizes a wallet send, signature, or order finalization.
const RAW=/^0:[0-9a-f]{64}$/;
const ORDER=/^[1-9][0-9]{0,19}$/;
const LIMIT=(1n<<64n)-1n;
/**
 * @param {{
 *  marketplace?: string,
 *  orderId?: string,
 *  vault?: string,
 *  apiKey?: string,
 *  fetcher?: typeof fetch,
 *  decodeAddress?: (encodedBoc: string) => string
 * }} options
 */
export async function verifyMainnetOrderVaultBinding({
 marketplace,orderId,vault,apiKey,fetcher=fetch,decodeAddress
}={}){
 if(!RAW.test(marketplace??"")||!RAW.test(vault??"")||
    typeof orderId!=="string"||!ORDER.test(orderId)||
    BigInt(orderId)>LIMIT||
    typeof apiKey!=="string"||apiKey.length<8||apiKey.length>256||
    typeof fetcher!=="function"||typeof decodeAddress!=="function")
  throw Error("Pinned Mainnet Marketplace order/Vault getter required");
 const response=await fetcher("https://toncenter.com/api/v3/runGetMethod",{
  method:"POST",headers:{"Accept":"application/json","Content-Type":"application/json","X-API-Key":apiKey},
  body:JSON.stringify({address:marketplace,method:"marketplaceReserveVaultV3",
   stack:[{type:"num",value:orderId}]}),
  redirect:"error",signal:AbortSignal.timeout(10000)
 });
 if(!response?.ok)throw Error("Mainnet per-order Marketplace getter unavailable");
 const payload=await response.json();
 if(!payload||typeof payload!=="object"||Array.isArray(payload)||
    payload.ok===false||payload.success===false)
  throw Error("Mainnet per-order Marketplace getter failed");
 const data=payload.result&&typeof payload.result==="object"&&!Array.isArray(payload.result)
  ?payload.result:payload;
 if(data.exit_code!==0||!Array.isArray(data.stack)||data.stack.length!==1)
  throw Error("Mainnet per-order Marketplace getter returned invalid stack");
 const entry=data.stack[0];
 const kind=Array.isArray(entry)?entry[0]:entry?.type;
 const raw=Array.isArray(entry)?entry[1]:entry?.value;
 const encoded=typeof raw==="string"?raw:raw?.bytes;
 if(!["slice","cell","tvm.Slice","tvm.Cell"].includes(kind)||
    typeof encoded!=="string"||encoded.length<16||encoded.length>4096||
    encoded.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
  throw Error("Mainnet per-order Marketplace getter returned invalid address BOC");
 const bytes=atob(encoded);
 if(btoa(bytes)!==encoded)throw Error("Noncanonical Mainnet Vault address BOC");
 const bound=decodeAddress(encoded);
 if(!RAW.test(bound??""))
  throw Error("Mainnet Marketplace returned invalid bound Vault");
 if(bound!==vault)throw Error("Marketplace order Vault differs from settlement progress");
 return Object.freeze({networkGlobalId:-239,marketplace,orderId,vault:bound,matched:true,
  masterchainFinalized:false,maySign:false,mayBroadcast:false});
}
