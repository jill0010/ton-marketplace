import {verifyWalletProof} from "./ton-proof.ts";
import {handleMiniApp} from "./handler.mjs";
// Release policy is read atomically with the authenticated projection, not Secrets.
const keys=["V4_OPS_CUSTOMER_BOT_TOKEN","SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","V4_OFFCHAIN_CATALOG_ENABLED","V4_OFFCHAIN_OBSERVER_ENABLED"];
Deno.serve(req=>handleMiniApp(req,Object.fromEntries(keys.map(key=>[key,Deno.env.get(key)])),fetch,()=>Math.floor(Date.now()/1000),verifyWalletProof));

