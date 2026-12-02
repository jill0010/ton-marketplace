// S08-05 F03: independent per-device TESTNET automatic review policy.
// This policy is NOT a substitute for fresh cryptographic evidence; it does
// not load signer secrets, issue signatures, or authorize broadcasting.
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";

const RAW=/^0:[0-9a-f]{64}$/;
const HASH=/^[0-9a-f]{64}$/;
export function inspectLocalAutoApprovalPolicy(statementBoc, policy, signerIndex, now=Math.floor(Date.now()/1000)) {
 if(!Number.isInteger(signerIndex)||signerIndex<0||signerIndex>2)
  throw Error("Signer index must be 0, 1 or 2");
 const s=inspectTestnetStatementBoc(statementBoc,now);
 if(s.schemaVersion!==2)throw Error("Automatic review requires schema-2 settlement");
 if(!policy||typeof policy!=="object"||Array.isArray(policy)||
    policy.version!==1||policy.mode!=="testnet-proof-review-only"||
    policy.networkGlobalId!==-3||policy.signerIndex!==signerIndex)
  throw Error("Unapproved local testnet policy");
 if(!RAW.test(policy.marketplace??"")||policy.marketplace!==s.marketplace)
  throw Error("Untrusted marketplace identity");
 // Until StateInit and immutable Vault identity can be independently verified
 // for arbitrary newly created orders, require an explicit per-device Vault pin.
 if(!RAW.test(policy.vault??"")||policy.vault!==s.vault)
  throw Error("Untrusted per-order Vault identity");
 if(!RAW.test(policy.buyer??"")||policy.buyer!==s.buyer)
  throw Error("Untrusted refund beneficiary");
 if(!Number.isSafeInteger(policy.epoch)||policy.epoch!==s.epoch||
    !Number.isSafeInteger(policy.minMasterchainSeqno)||s.masterchainSeqno<policy.minMasterchainSeqno)
  throw Error("Verifier epoch or Masterchain policy mismatch");
 if(policy.principalNano!=="200000000"||s.principal!==policy.principalNano||
    s.settledAmount!==policy.principalNano)
  throw Error("Reserve principal or settlement amount mismatch");
 if(typeof policy.orderId!=="string"||policy.orderId!==s.orderId||
    typeof policy.operationId!=="string"||policy.operationId!==s.operationId||
    typeof policy.queryId!=="string"||policy.queryId!==s.queryId)
  throw Error("Order and operation identity not pinned");
 if(typeof policy.dispatchTemplateHash!=="string"||!HASH.test(policy.dispatchTemplateHash)||
    policy.dispatchTemplateHash!==s.dispatchTemplateHash)
  throw Error("Vault message template commitment mismatch");
 // A cryptographic chain verification must run after this policy check.
 // Never translate local policy membership into maySign=true.
 return Object.freeze({signerIndex,networkGlobalId:-3,statementHash:s.statementHash,
  marketplace:s.marketplace,vault:s.vault,buyer:s.buyer,orderId:s.orderId,
  operationId:s.operationId,queryId:s.queryId,dispatchTemplateHash:s.dispatchTemplateHash,
  policyIdentityMatched:true,cryptographicEvidenceVerified:false,
  independentCustodyVerified:false,maySign:false,mayBroadcast:false});
}
