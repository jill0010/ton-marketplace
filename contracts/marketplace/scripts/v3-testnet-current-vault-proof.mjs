// S08-05 F03: current Vault state must be authenticated against an
// independently verified TESTNET shard-state account Merkle inclusion path.
// Historical transaction HASH_UPDATE and an RPC "latest" flag are insufficient.
// Fail closed until an actual authenticated current account proof exists.
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";

export function inspectCurrentVaultProofRequirement({
 statementBoc, currentProof, historicalReview, now=Math.floor(Date.now()/1000)
}){
 const statement=inspectTestnetStatementBoc(statementBoc,now);
 if(statement.schemaVersion!==2||statement.networkGlobalId!==-3)
  throw Error("Current Vault proof requires schema-2 TON testnet");
 if(!historicalReview||
    historicalReview.statementHash!==statement.statementHash||
    historicalReview.vault!==statement.vault||
    historicalReview.authenticatedVaultStateAtTransaction!==true||
    historicalReview.maySign!==false)
  throw Error("Authenticated historical Vault post-state review required");
 // Only locally validated Merkle proof bytes against a checkpoint-anchored
 // Masterchain and its exact shard state can authorize a current-state claim.
 // There is no such verifier in this repository yet. Reject ALL external
 // claims, including a JSON flag that pretends the proof was verified.
 if(!currentProof||typeof currentProof!=="object"||
    currentProof.networkGlobalId!==-3||
    currentProof.account!==statement.vault)
  throw Error("Missing correct-network current Vault proof");
 throw Error("CURRENT_SHARD_STATE_ACCOUNT_MERKLE_PROOF_NOT_IMPLEMENTED");
}
