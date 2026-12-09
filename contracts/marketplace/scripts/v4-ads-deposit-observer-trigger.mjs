// Dedicated Ads deposit observer. No marketplace runtime, signing or broadcast entrypoint.
import {readFileSync,writeFileSync,renameSync,accessSync,constants} from "node:fs";
import {pathToFileURL} from "node:url";
import {runAdsDepositObserverOnce} from "./v4-ads-deposit-observer.mjs";
import {inspectPinnedMainnetLiteConfig} from "./v3-mainnet-masterchain-proof.mjs";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export async function depositCycle({cursorFile,options,observe=runAdsDepositObserverOnce}){
 let after=null;
 try{const s=JSON.parse(readFileSync(cursorFile,"utf8"));if(s.after!==null&&!UUID.test(s.after))throw Error("Invalid cursor");after=s.after}catch(e){if(e?.code!=="ENOENT")throw e}
 const result=await observe({...options,after});
 if(result.maySign!==false||result.mayBroadcast!==false||!Number.isInteger(result.errors)||result.errors<0||
    (result.nextAfter!==null&&(!UUID.test(result.nextAfter)||(after!==null&&result.nextAfter<=after))))throw Error("Invalid observer result");
 writeFileSync(cursorFile+".tmp",JSON.stringify({after:result.nextAfter})+"\n",{mode:0o600});
 renameSync(cursorFile+".tmp",cursorFile);
 return result;
}
async function main(){
 const tokenFile=process.env.V4_ADS_PROOF_TOKEN_FILE;
 const anonKey=process.env.V4_ADS_SUPABASE_ANON_KEY;
 const binary=process.env.V4_ADS_LITE_CLIENT_BINARY;
 const config=process.env.V4_ADS_LITE_CLIENT_CONFIG;
 const cursorFile=process.env.V4_ADS_DEPOSIT_CURSOR_FILE;
 if(!tokenFile||!anonKey||!binary||!config||!cursorFile)throw Error("Missing deposit observer configuration");
 accessSync(binary,constants.X_OK);
 const pinned=inspectPinnedMainnetLiteConfig(readFileSync(config));
 if(pinned.networkGlobalId!==-239)throw Error("Incorrect Mainnet config");
 const result=await depositCycle({cursorFile,options:{token:readFileSync(tokenFile,"utf8").trim(),anonKey,binary,config,onError:error=>console.error(JSON.stringify({adsDepositError:error}))}});
 console.log(JSON.stringify({adsDeposits:result}));
 if(result.errors!==0)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error("Ads deposit observer failed; inspect configuration and connectivity without exposing tokens");process.exitCode=1});
