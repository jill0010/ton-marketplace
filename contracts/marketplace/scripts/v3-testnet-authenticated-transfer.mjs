// Read-only testnet composition. Never accepts externally asserted proof flags.
import {verifyTestnetShardAccount,parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {verifyExactTransferAcrossBlocks} from "./v3-testnet-block-transfer.mjs";
export function verifyTestnetAuthenticatedTransfer({binary,config,serverIndex=0,sourceBytes,recipientBytes,options,sourceAnchor,recipientAnchor}){
 const transfer=verifyExactTransferAcrossBlocks(sourceBytes,recipientBytes,options);
 const proofs=[];
 for(const [locator,anchor] of [[options.sourceTransaction,sourceAnchor],[options.recipientTransaction,recipientAnchor]]){
  if(!anchor)throw Error("Missing independent Masterchain anchor");
  const expected=parseLiteBlockId(locator.shardBlock,0);
  const proof=verifyTestnetShardAccount({
   binary,config,serverIndex,account:locator.account,shardBlock:expected,
   masterchainSeqno:anchor.masterchainSeqno,
   masterchainRootHash:anchor.masterchainRootHash,
   masterchainFileHash:anchor.masterchainFileHash
  });
  if(proof.networkGlobalId!==-3||proof.masterchainProofVerified!==true||
     proof.shardDescriptorChecked!==true||proof.shardBlock!==expected||
     proof.account!==locator.account.toLowerCase())throw Error("Authenticated shard binding mismatch");
  proofs.push(proof);
 }
 // Exact inclusion is bound to both locally verified shard heads.
 // Successful credit/transaction phases and NFT ownership are separate gates.
 return {...transfer,sourceAnchor:proofs[0].masterchainBlock,recipientAnchor:proofs[1].masterchainBlock,
   cryptographicTransactionInclusionVerified:true,payoutFinal:false,maySign:false};
}
