// Local testnet enrollment only. Never transmit or print private material.
import { randomBytes, createPrivateKey, createPublicKey } from "node:crypto";
import { openSync, writeFileSync, closeSync } from "node:fs";
import { resolve } from "node:path";
const index = Number(process.argv[2]);
const path = process.argv[3];
if (!/^[012]$/.test(process.argv[2] ?? "") || !path || process.argv.length !== 4) {
  throw new Error("Usage: node v3-enroll-testnet-signer.mjs <0|1|2> <private-file-outside-repo>");
}
const seed = randomBytes(32);
try {
  const key = createPrivateKey({key: Buffer.concat([Buffer.from("302e020100300506032b657004220420","hex"),seed]),format:"der",type:"pkcs8"});
  const publicKey = createPublicKey(key).export({format:"der",type:"spki"}).subarray(-32).toString("hex");
  const fd = openSync(resolve(path),"wx",0o600);
  try { writeFileSync(fd, seed.toString("hex")+"\n"); } finally { closeSync(fd); }
  console.log(JSON.stringify({networkGlobalId:-3,index,publicKey,publicKeyDecimal:BigInt("0x"+publicKey).toString()},null,2));
} finally { seed.fill(0); }
