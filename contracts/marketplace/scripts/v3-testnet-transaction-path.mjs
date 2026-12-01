// Read-only exact transaction inclusion diagnostic adapter.
// Account/LT inclusion and transaction hash diagnostics are separate checks.
// No signing authority: exact transaction cell binding remains required.
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {verifyTestnetShardAccount} from "./v3-testnet-shard-proof.mjs";
import {execFileSync} from "node:child_process";
import {assertExactTestnetTransactionCell} from "./v3-testnet-transaction-cell.mjs";
const BAD=/failed query:|fatal error|invalid proof|proof[^\r\n]*(?:invalid|error)|error checking|cannot deserialize|mismatch|transaction not found|different block/i;
export function validateTransactionLocator({account,lt,hash,shardBlock}){
 if(typeof account!=="string"||!/^0:[0-9a-f]{64}$/i.test(account))throw Error("Invalid account");
 if(typeof lt!=="string"||! /^[1-9][0-9]{0,19}$/.test(lt)||BigInt(lt)>=(1n<<64n))throw Error("Invalid LT");
 if(typeof hash!=="string"||! /^[0-9a-f]{64}$/i.test(hash)||/^0+$/.test(hash))throw Error("Invalid transaction hash");
 return {account:account.toLowerCase(),lt,hash:hash.toLowerCase(),shardBlock:parseLiteBlockId(shardBlock,0)};
}
export function verifyTestnetTransactionPath(options){
 const locator=validateTransactionLocator(options);
 const anchor=verifyTestnetShardAccount({...options,account:locator.account,shardBlock:locator.shardBlock});
 if(!anchor.shardDescriptorChecked)throw Error("Missing authenticated shard descriptor");
 const run=command=>execFileSync(options.binary,["-C",options.config,"-i",String(options.serverIndex??0),"-t","25","-c",command],{encoding:"utf8",timeout:35000,maxBuffer:8*1024*1024});
 const path=run("dumptrans "+locator.shardBlock+" "+locator.account+" "+locator.lt);
 if(BAD.test(path)||! /transaction is /i.test(path))throw Error("Transaction path not confirmed");
 const hash=run("lasttrans "+locator.account+" "+locator.lt+" "+locator.hash+" 1");
 const short=locator.shardBlock.split("):")[0]+")";
 if(BAD.test(hash)||!hash.toLowerCase().includes(("transaction #0 from block "+short).toLowerCase()))throw Error("Transaction hash diagnostic not confirmed");
 return {...locator,networkGlobalId:-3,accountLtPathDiagnostic:true,transactionHashDiagnostic:true,cryptographicTransactionInclusionVerified:false,maySign:false};
}

// Additional local Cell decoding cannot turn diagnostic output into an
// authenticated Merkle branch. It prevents the statement and supplied BOC
// from referring to different transactions while keeping signing disabled.
export function verifyTestnetTransactionCellAndPath(options) {
 const locator=validateTransactionLocator(options);
 const cell=assertExactTestnetTransactionCell(options.transactionBoc,locator);
 const path=verifyTestnetTransactionPath(options);
 if(!path.accountLtPathDiagnostic||!path.transactionHashDiagnostic)
   throw Error("Missing exact transaction path diagnostics");
 return {...path,transactionCellIdentityMatches:cell.transactionCellIdentityMatches,
   cryptographicTransactionInclusionVerified:false,maySign:false};
}
