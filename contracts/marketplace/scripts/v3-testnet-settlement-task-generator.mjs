// Testnet review task producer. Does not authorize signing or broadcast.
import { inspectTestnetStatementBoc } from "./v3-testnet-statement-inspect.mjs";
import { prepareIndependentSettlement } from "./v3-independent-settlement.mjs";
import { verifyLocalAutomaticReview } from "./v3-testnet-auto-approval-policy.mjs";
import { verifyVaultPostStateAtAuthenticatedTransaction } from "./v3-testnet-vault-account-proof.mjs";
export async function generateReviewTask({fields,bundles,token,now=Math.floor(Date.now()/1000)}) {
 if(fields?.networkGlobalId!==-3 || fields?.schemaVersion!==2) throw Error("Testnet schema 2 required");
 if(!Array.isArray(bundles)||bundles.length!==3) throw Error("Three review bundles required");
 if(typeof token!=="string"||token.length<32) throw Error("Relay admin token required");
 const prepared=prepareIndependentSettlement(fields);
 const s=inspectTestnetStatementBoc(prepared.statementBoc,now);
 for(let i=0;i<3;i++){
  const b=bundles[i];
  const review=verifyLocalAutomaticReview({statementBoc:prepared.statementBoc,policy:b.policy,signerIndex:i,evidence:b.evidence,localProof:b.localProof,now});
  const vault=verifyVaultPostStateAtAuthenticatedTransaction({statementBoc:prepared.statementBoc,policy:b.vaultProof.policy,expectedCodeHash:b.vaultProof.expectedCodeHash,proof:b.vaultProof.proof,local:b.vaultProof.local,now});
  if(review.statementHash!==s.statementHash||review.cryptographicEvidenceVerified!==true||vault.statementHash!==s.statementHash||vault.authenticatedVaultStateAtTransaction!==true) throw Error("Incomplete review evidence");
 }
 const response=await fetch("http://127.0.0.1:8787/tasks",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(prepared),redirect:"error",signal:AbortSignal.timeout(10000)});
 const result=await response.json();
 if(response.status===400&&result.error==="duplicate task") return {id:s.statementHash,duplicate:true,maySign:false};
 if(response.status!==201||result.id!==s.statementHash) throw Error("Relay rejected review task");
 return {id:result.id,duplicate:false,maySign:false};
}
