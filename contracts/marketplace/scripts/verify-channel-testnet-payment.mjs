// Read-only VPS entry point. All paths refer to locally acquired testnet evidence.
// No deployment, DB write, signer key access, or broadcast.
import {readFileSync,statSync} from "node:fs";
import {isAbsolute} from "node:path";
import {Cell} from "@ton/core";
import {verifyHistoricalChannelPayment} from "./channel-payment-proof.mjs";
const [path]=process.argv.slice(2);
if(process.argv.length!==3||!path||!isAbsolute(path)||statSync(path).size>65536)throw Error("Usage: node scripts/verify-channel-testnet-payment.mjs /absolute/review-manifest.json");
const input=JSON.parse(readFileSync(path,"utf8"));
for(const p of [input.codeFile,input.recipientBindingKeyFile])if(typeof p!=="string"||!isAbsolute(p))throw Error("Absolute reviewed configuration paths required");
if(statSync(input.codeFile).size>1048576||statSync(input.recipientBindingKeyFile).size>128)throw Error("Invalid configuration size");
const roots=Cell.fromBoc(readFileSync(input.codeFile));
if(roots.length!==1||roots[0].isExotic)throw Error("One compiled code root required");
const binding=readFileSync(input.recipientBindingKeyFile,"utf8").trim();
if(!/^[a-f0-9]{64}$/.test(binding))throw Error("Invalid recipient commitment key file");
const report=verifyHistoricalChannelPayment({order:input.order,config:{code:roots[0],reviewedCodeHash:input.reviewedCodeHash,treasury:input.treasury,validatorKeys:input.validatorKeys,recipientBindingKey:Buffer.from(binding,"hex")},proof:input.proof,local:input.local});
console.log(JSON.stringify(report,null,2));
