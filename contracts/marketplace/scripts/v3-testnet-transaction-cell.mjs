// Offline exact transaction Cell identity, WITHOUT accepting an untrusted
// BOC as a proof of blockchain inclusion or authorizing a signature.
// Transaction TL-B starts: transaction$0111 account_addr:bits256 lt:uint64.
import {Cell,loadTransaction} from "@ton/core";

const HASH=/^[0-9a-f]{64}$/i;
const DEC=/^[1-9][0-9]*$/;

// Exact transaction TL-B decoding is network-neutral. This verifies its
// identity and content hash only; a Mainnet transaction is not final until
// its containing shard block is authenticated from Masterchain.
export function assertExactNetworkTransactionCell(boc,{account,lt,hash},networkGlobalId){
 if(![-3,-239].includes(networkGlobalId))
  throw Error("Unsupported transaction network");
 if(typeof account!=="string"||!/^0:[a-f0-9]{64}$/i.test(account)
    ||typeof lt!=="string"||!DEC.test(lt)||BigInt(lt)>=(1n<<64n)
    ||typeof hash!=="string"||!HASH.test(hash)||/^0+$/.test(hash))
   throw Error("Invalid expected workchain-zero transaction identity");
 if(typeof boc!=="string"||boc.length<12||boc.length>131072||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(boc))throw Error("Invalid transaction BOC encoding");
 const bytes=Buffer.from(boc,"base64");
 if(bytes.toString("base64")!==boc)throw Error("Noncanonical transaction BOC");
 const roots=Cell.fromBoc(bytes);
 if(roots.length!==1)throw Error("Expected exactly one transaction root");
 const cell=roots[0];
 if(cell.isExotic)throw Error("Expected ordinary transaction root Cell");
 if(cell.hash().toString("hex")!==hash.toLowerCase())
   throw Error("Transaction cell hash does not match exact expected hash");
 const slice=cell.beginParse();
 if(slice.remainingBits<268||slice.loadUint(4)!==0b0111)
   throw Error("Invalid TON transaction TL-B header");
 const cellAccount=slice.loadUintBig(256).toString(16).padStart(64,"0");
 const cellLt=slice.loadUintBig(64).toString();
 if(cellAccount!==account.slice(2).toLowerCase()||cellLt!==lt)
   throw Error("Transaction Cell account/LT mismatch");
 // Verify the full Transaction TL-B structure, not just an attacker-made
 // header with an otherwise valid, self-consistent cell hash.
 let transaction;
 try { transaction=loadTransaction(cell.beginParse()); }
 catch { throw Error("Malformed transaction TL-B"); }
 if(transaction.address!==BigInt("0x"+cellAccount)||transaction.lt!==BigInt(lt))
   throw Error("Decoded transaction identity mismatch");
 return {
  networkGlobalId,account:account.toLowerCase(),lt,hash:hash.toLowerCase(),
  transactionCellIdentityMatches:true,
  // A valid cell hash alone proves nothing about block inclusion: the cell
  // must also be cryptographically bound to authenticated block Merkle data.
  cryptographicTransactionInclusionVerified:false,maySign:false,
 };
}

// Preserve all existing Testnet call sites and their strict network pin.
export function assertExactTestnetTransactionCell(boc,locator){
 return assertExactNetworkTransactionCell(boc,locator,-3);
}
