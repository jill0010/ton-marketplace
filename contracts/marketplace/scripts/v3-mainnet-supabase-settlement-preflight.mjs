// S09 production wiring check: intentionally invalid requests can NEVER reach
// the wallet, the on-chain verifier, or the irreversible DB submission lock.
// This is a connectivity/authentication diagnostic, not release approval.
import {readFileSync,lstatSync} from "node:fs";
import {isAbsolute,resolve} from "node:path";
import {fileURLToPath} from "node:url";

const HOST="qmvvlkierfiogituccbo.supabase.co";
const PATH="/functions/v1/v3-mainnet-settlement-sign";
function operatorToken(tokenFile){
 if(!isAbsolute(tokenFile??"")||/testnet/i.test(tokenFile))
  throw Error("S09 preflight requires a private absolute operator token path");
 const stat=lstatSync(tokenFile);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||
    stat.size<33||stat.size>512)
  throw Error("Unsafe S09 preflight operator token file");
 const token=readFileSync(tokenFile,"utf8").trim();
 if(token.length<32||token.length>256||/\s/.test(token))
  throw Error("Invalid S09 preflight operator token");
 return token;
}
export async function probeS09SupabaseSettlementSigner({endpoint,tokenFile,fetcher=fetch}={}){
 let url;
 try{url=new URL(endpoint)}catch{throw Error("Invalid S09 preflight endpoint")}
 if(url.protocol!=="https:"||url.hostname!==HOST||url.pathname!==PATH||
    url.port||url.username||url.password||url.search||url.hash)
  throw Error("S09 preflight endpoint not pinned");
 if(typeof fetcher!=="function")throw Error("Invalid S09 preflight fetcher");
 const token=operatorToken(tokenFile);
 const invoke=async authorization=>{
  // The empty object fails EXACT_KEYS validation before TonClient, lock or send.
  const response=await fetcher(url.href,{
   method:"POST",
   headers:{authorization,"content-type":"application/json","cache-control":"no-store"},
   body:"{}",redirect:"error",signal:AbortSignal.timeout(15000)
  });
  let reply;
  try{reply=await response.json()}catch{throw Error("S09 preflight unexpected JSON response")}
  if(!reply||typeof reply!=="object"||reply.success!==false||
     typeof reply.error!=="string")
   throw Error("S09 preflight unexpected response shape");
  return {status:response.status,error:reply.error};
 };
 const denied=await invoke("Bearer invalid-s09-preflight-credential");
 if(denied.status!==401||denied.error!=="Unauthorized settlement operator")
  throw Error("S09 preflight unauthenticated request not rejected");
 const allowed=await invoke("Bearer "+token);
 // The authentication check runs BEFORE release flags and request parsing.
 // Never claim live signing is available simply because this probe passes.
 const disabled=allowed.status===503&&allowed.error==="Mainnet settlement service not released";
 const enabled=allowed.status===422&&allowed.error==="Unpinned S09 Mainnet settlement request";
 if(!disabled&&!enabled)
  throw Error("S09 preflight authenticated request has unexpected response");
 return Object.freeze({
  endpointReachable:true,unauthorizedRejected:true,operatorAuthenticated:true,
  releaseState:disabled?"disabled":"enabled",
  transactionSubmitted:false
 });
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const result=await probeS09SupabaseSettlementSigner({
   endpoint:process.env.V3_MAINNET_SUPABASE_SETTLEMENT_ENDPOINT,
   tokenFile:process.env.V3_MAINNET_SUPABASE_SETTLEMENT_TOKEN_FILE
  });
  console.log(JSON.stringify(result));
 }catch(error){
  // Fixed errors only; never print token, URL response body or private env values.
  console.error("S09 signer preflight failed:",error instanceof Error?error.message:"Unknown error");
  process.exitCode=1;
 }
}
