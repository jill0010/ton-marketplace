// S09 Mainnet relay: public verification keys, no signer seeds or transaction submission.
import {readFileSync,lstatSync} from "node:fs";
import {isAbsolute,dirname} from "node:path";
import {createRelay} from "./v3-testnet-signer-relay.mjs";

import {mainnetRuntime,V4_MARKETPLACE} from "./v4-mainnet-runtime.mjs";
const HEX=/^[0-9a-f]{64}$/;
function privateFile(path, owner="relay") {
 if(typeof path!=="string"||!isAbsolute(path)||/testnet/i.test(path))
  throw Error("Isolated absolute Mainnet "+owner+" file required");
 const st=lstatSync(path);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0)
  throw Error("Mainnet "+owner+" file must be a private regular file");
 return readFileSync(path,"utf8");
}
export function validateMainnetRelayConfig({storagePath,keyFile,tokens,keys}) {
 if(typeof storagePath!=="string"||!isAbsolute(storagePath)||/testnet/i.test(storagePath))
  throw Error("Isolated Mainnet relay data path required");
 if(typeof keyFile!=="string"||!isAbsolute(keyFile)||/testnet/i.test(keyFile))
  throw Error("Isolated Mainnet relay key path required");
 if(typeof tokens!=="object"||tokens===null||
    Object.values(tokens).length!==4||
    [tokens.admin,tokens[0],tokens[1],tokens[2]].some(x=>typeof x!=="string"||x.length<32||x.length>256||x.startsWith("REPLACE_"))||
    new Set([tokens.admin,tokens[0],tokens[1],tokens[2]]).size!==4)
  throw Error("Four distinct production relay tokens required");
 if(!Array.isArray(keys)||keys.length!==3||keys.some(k=>typeof k!=="string"||!HEX.test(k))||new Set(keys).size!==3)
  throw Error("Three distinct pinned Mainnet signer public keys required");
 return {tokens,trustedKeys:keys,storagePath,networkGlobalId:-239};
}
async function main() {
 const env=process.env;
 if(env.V3_MAINNET_RELAY_ENABLED!=="true")throw Error("Mainnet relay disabled");
 const storagePath=env.V3_MAINNET_RELAY_DB_FILE;
 const keyFile=env.V3_MAINNET_RELAY_PUBLIC_KEYS_FILE;
 if(!storagePath||!keyFile||!isAbsolute(storagePath)||!isAbsolute(keyFile)||
    /testnet/i.test(storagePath+" "+keyFile))throw Error("Separate Mainnet storage and public keys required");
 const tokens={admin:env.V3_MAINNET_RELAY_ADMIN_TOKEN,0:env.V3_MAINNET_RELAY_SIGNER_0_TOKEN,1:env.V3_MAINNET_RELAY_SIGNER_1_TOKEN,2:env.V3_MAINNET_RELAY_SIGNER_2_TOKEN};
 const keys=JSON.parse(privateFile(keyFile,"public keys"));
 const config=validateMainnetRelayConfig({storagePath,keyFile,tokens,keys});
 const declared=env.MAINNET_RUNTIME_CHAIN_VERSION??"v3-mainnet";
 if(!["v3-mainnet","v4-mainnet"].includes(declared))throw Error("Unknown Mainnet relay version");
 const runtime=mainnetRuntime(declared==="v4-mainnet"?V4_MARKETPLACE:null);
 if(runtime.version==="v4"&&(storagePath!==runtime.state+"relay/tasks.json"||keyFile!==runtime.etc+"relay/public-keys.json"))throw Error("V4 requires separate relay storage and keys");
 createRelay(config).listen(runtime.port,"127.0.0.1",()=>console.log("Mainnet 3/3 relay ready (assembly only; no broadcast)"));
}
if(process.argv[1]&&import.meta.url===new URL("file://"+process.argv[1]).href)await main();
