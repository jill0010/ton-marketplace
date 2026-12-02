// S08 F03: testnet settlement submission gate.
// This is a pure, fail-closed preflight contract. No private keys or broadcast.
// A historical authenticated transaction post-state is NOT a live account proof.
import {Cell} from "@ton/core";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";

const HEX=/^[0-9a-f]{64}$/;
const RAW=/^0:[0-9a-f]{64}$/;
export function inspectTestnetSettlementSubmission({assembled,proof,authorization,now=Math.floor(Date.now()/1000)}){
 if(!assembled||assembled.networkGlobalId!==-3||
    assembled.quorumVerified!==true||assembled.mayBroadcast!==false||
    !HEX.test(assembled.statementHash??"")||
    !RAW.test(assembled.vault??""))
  throw Error("Unverified testnet 3/3 assembly");
 if(typeof assembled.bodyBoc!=="string"||assembled.bodyBoc.length>16384)
  throw Error("Missing bounded testnet settlement body");
 const cells=Cell.fromBoc(Buffer.from(assembled.bodyBoc,"base64"));
 if(cells.length!==1)throw Error("Expected one settlement body root");
 const root=cells[0].beginParse();
 if(root.loadUint(32)!==0x72730503)throw Error("Unexpected Vault submission opcode");
 const statement=root.loadRef();
 root.loadRef();root.endParse();
 const s=inspectTestnetStatementBoc(statement.toBoc().toString("base64"),now);
 if(s.schemaVersion!==2||s.statementHash!==assembled.statementHash||
    s.vault!==assembled.vault||s.networkGlobalId!==-3||
    s.marketplace!==assembled.marketplace||
    s.orderId!==assembled.orderId||s.epoch!==assembled.epoch)
  throw Error("Settlement statement and assembly identity mismatch");
 // The wallet must be the same testnet wallet allowed by ReserveVaultV3.
 // No client-supplied authorization boolean can substitute for that binding.
 if(!authorization||authorization.networkGlobalId!==-3||
    !RAW.test(authorization.sender??"")||
    !RAW.test(authorization.owner??"")||
    !RAW.test(authorization.marketplace??"")||
    authorization.marketplace!==s.marketplace||
    (authorization.sender!==authorization.marketplace&&authorization.sender!==authorization.owner))
  throw Error("Sender is not Vault marketplace or owner");
 // Proof must come from a separately authenticated CURRENT shard-state
 // account inclusion adapter (not a transaction's historical HASH_UPDATE).
 // No such adapter is yet implemented. Keep all broadcasts disabled.
 if(proof?.authenticatedCurrentShardAccount!==true||
    proof?.latestMasterchainProofVerified!==true||
    proof?.subsequentTransactionsExcluded!==true||
    proof?.account===undefined||proof.account!==s.vault)
  throw Error("Authenticated current Vault account proof unavailable");
 throw Error("TESTNET_SETTLEMENT_BROADCAST_NOT_IMPLEMENTED");
}
