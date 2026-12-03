import {createHash} from "node:crypto";
import {existsSync,readFileSync} from "node:fs";
import {Cell} from "@ton/core";
export function orderIdentity(s){
 if(s.networkGlobalId!==-3||!/^0:[0-9a-f]{64}$/.test(s.marketplace)||!/^0:[0-9a-f]{64}$/.test(s.vault)||!/^[1-9][0-9]{0,19}$/.test(String(s.orderId)))throw Error("Invalid testnet order identity");
 return createHash("sha256").update(JSON.stringify([-3,s.marketplace,s.vault,String(s.orderId)])).digest("hex");
}
export function orderLockPath(root,s){return root+"/order-"+orderIdentity(s)+".submitting";}
export function hasOrderLock(root,s){
 if(existsSync(orderLockPath(root,s)))return true;
 const legacy=root+"/order-"+s.orderId+".submitting";
 if(!existsSync(legacy))return false;
 // Unknown or corrupt legacy locks must block rather than permit a retry.
 const lock=JSON.parse(readFileSync(legacy,"utf8"));
 if(lock.networkGlobalId!==-3||String(lock.orderId)!==String(s.orderId)||!/^[0-9a-f]{64}$/.test(lock.statementHash))throw Error("Invalid legacy order lock");
 const record=JSON.parse(readFileSync(root+"/"+lock.statementHash+".json","utf8"));
 const roots=Cell.fromBoc(Buffer.from(record.bodyBoc,"base64"));
 if(roots.length!==1)throw Error("Invalid legacy settlement body");
 const b=roots[0].beginParse();
 if(b.loadUint(32)!==0x72730503)throw Error("Invalid legacy settlement opcode");
 const statement=b.loadRef();b.loadRef();b.endParse();
 if(statement.hash().toString("hex")!==lock.statementHash||record.statementHash!==lock.statementHash||String(record.orderId)!==String(s.orderId))throw Error("Legacy lock identity mismatch");
 // Conservatively retain the lock for any matching Vault, even if marketplace metadata differs.
 if(!/^0:[0-9a-f]{64}$/.test(record.vault))throw Error("Invalid legacy Vault");
 return record.vault===s.vault;
}
