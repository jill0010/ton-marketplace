// Isolated production relay. No signing keys or transaction submission.
import {readFileSync} from "node:fs";
import {isAbsolute} from "node:path";
import {createRelay} from "./v3-testnet-signer-relay.mjs";
const env=process.env;
if(env.V3_MAINNET_RELAY_ENABLED!=="true") throw Error("Mainnet relay disabled");
const storagePath=env.V3_MAINNET_RELAY_DB_FILE;
const keyFile=env.V3_MAINNET_RELAY_PUBLIC_KEYS_FILE;
if(!storagePath||!keyFile||!isAbsolute(storagePath)||!isAbsolute(keyFile)||/testnet/i.test(storagePath+" "+keyFile)) throw Error("Separate mainnet storage and public keys required");
const tokens={admin:env.V3_MAINNET_RELAY_ADMIN_TOKEN,0:env.V3_MAINNET_RELAY_SIGNER_0_TOKEN,1:env.V3_MAINNET_RELAY_SIGNER_1_TOKEN,2:env.V3_MAINNET_RELAY_SIGNER_2_TOKEN};
if(Object.values(tokens).some(t=>typeof t!=="string"||t.length<32)) throw Error("Missing mainnet relay tokens");
const trustedKeys=JSON.parse(readFileSync(keyFile,"utf8"));
createRelay({tokens,trustedKeys,storagePath,networkGlobalId:-239}).listen(8788,"127.0.0.1",()=>console.log("Mainnet quorum relay ready; no broadcast capability"));
