// TESTNET instance-scoped idempotency. Legacy submission attempts are preserved.
// Never infer that a failed Acton process means no chain transaction occurred.
import {createHash} from "node:crypto";
import {existsSync,readFileSync} from "node:fs";
import {Cell} from "@ton/core";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";
const RAW=/^0:[0-9a-f]{64}$/;
const HEX=/^[0-9a-f]{64}$/;
export function orderIdentity(s){
 if(s.networkGlobalId!==-3||!RAW.test(s.marketplace??"")||!RAW.test(s.vault??"")||
    !/^[1-9][0-9]{0,19}$/.test(String(s.orderId??"")))
   throw Error("Invalid testnet order identity");
 return createHash("sha256").update(JSON.stringify([-3,s.marketplace,s.vault,String(s.orderId)])).digest("hex");
}
export function orderLockPath(root,s){return root+"/order-"+orderIdentity(s)+".submitting";}
// Resolve the legacy statement through its signed/verified body, not merely
// through its untrusted JSON "vault" field.
export function inspectLegacyOrderLock(root,id){
 const legacy=root+"/order-"+id+".submitting";
 if(!existsSync(legacy))return null;
 const lock=JSON.parse(readFileSync(legacy,"utf8"));
 if(lock.networkGlobalId!==-3||String(lock.orderId)!==String(id)||!HEX.test(lock.statementHash??""))
  throw Error("Invalid legacy order lock");
 const record=JSON.parse(readFileSync(root+"/"+lock.statementHash+".json","utf8"));
 const roots=Cell.fromBoc(Buffer.from(record.bodyBoc,"base64"));
 if(roots.length!==1)throw Error("Invalid legacy settlement body");
 const b=roots[0].beginParse();
 if(b.loadUint(32)!==0x72730503)throw Error("Invalid legacy settlement opcode");
 const statement=b.loadRef();b.loadRef();b.endParse();
 if(statement.hash().toString("hex")!==lock.statementHash||
    record.statementHash!==lock.statementHash||
    String(record.orderId)!==String(id))throw Error("Legacy lock identity mismatch");
 // Expired statements are permitted for identification; they are NEVER
 // reused for signing. Decode against their original creation timestamp.
 if(!Number.isSafeInteger(lock.createdAt)||lock.createdAt<=0)
  throw Error("Invalid legacy lock timestamp");
 // Candidate may have been signed shortly BEFORE the lock was created.
 // Check the original short validity window without requiring current freshness.
 const s=inspectTestnetStatementBoc(statement.toBoc().toString("base64"),
   Math.floor(lock.createdAt/1000)-120);
 if(s.statementHash!==lock.statementHash||s.orderId!==String(id)||
    s.networkGlobalId!==-3||s.vault!==record.vault||
    s.marketplace!==record.marketplace)
  throw Error("Legacy statement and recorded instance mismatch");
 return {networkGlobalId:-3,marketplace:s.marketplace,vault:s.vault,
  orderId:s.orderId,statementHash:lock.statementHash};
}
export function hasOrderLock(root,s){
 if(existsSync(orderLockPath(root,s)))return true;
 const legacy=inspectLegacyOrderLock(root,s.orderId);
 if(!legacy)return false;
 // Retain a historical attempt only against the exact deployed instance.
 return orderIdentity(legacy)===orderIdentity(s);
}
