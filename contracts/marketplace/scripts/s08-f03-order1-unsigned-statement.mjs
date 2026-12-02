// Prepare one unsigned, short-lived TESTNET statement from archived Order 1 evidence.
// No private keys, network calls, approvals or broadcasts.
import {Cell} from '@ton/core';
import {verifyAuthenticatedRefundActionPreimage} from './v3-testnet-action-preimage-proof.mjs';
import {readFileSync} from 'node:fs';
import {buildV3SettlementStatement} from './v3-settlement-statement.mjs';
import {inspectTestnetStatementBoc} from './v3-testnet-statement-inspect.mjs';
const now=Math.floor(Date.now()/1000);
// The archived Acton final c5 BOC is an immutable input authenticated by
// the read-only workflow against the Masterchain-linked exact dispatch TX.
// A one-ref Tolk OutMessage.toCell() wrapper binds the c5 MessageRelaxed to
// the stored Vault template. Missing evidence must fail closed.
const [c5Path,txPath]=process.argv.slice(2);
if(!c5Path||!txPath)throw Error('Usage: node s08-f03-order1-unsigned-statement.mjs <verified-c5.boc> <refund-transaction.boc>');
const c5Bytes=readFileSync(c5Path),txRoots=Cell.fromBoc(readFileSync(txPath));
if(txRoots.length!==1||txRoots[0].hash().toString('hex')!=='1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6')
 throw Error('Unverified historic dispatch transaction input');
const binding=verifyAuthenticatedRefundActionPreimage({
 dispatchTransactionCell:txRoots[0],actionListBoc:c5Bytes,
 storedTemplateHash:'6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee',
 buyer:'0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d',
 amountNano:'200000000',
 receiptBodyHash:'d6d7f40763d381bb3aaf550bcec00dd42bbd3baed8aed47f893f4059b7085413'
});
if(binding.templateActionBindingVerified!==true||binding.maySign!==false||binding.mayBroadcast!==false)
 throw Error('Historical c5/template binding not established');
const body=Cell.fromBoc(Buffer.from('b5ee9c720101010100230000417273050600000000000000010000000000000001000000000000000140bebc2008','hex'));
if(body.length!==1||body[0].hash().toString('hex')!=='d6d7f40763d381bb3aaf550bcec00dd42bbd3baed8aed47f893f4059b7085413')throw Error('Archived refund body hash mismatch');
const s=body[0].beginParse();
if(s.loadUint(32)!==0x72730506)throw Error('Wrong refund opcode');
const orderId=s.loadUintBig(64),operationId=s.loadUintBig(64),queryId=s.loadUintBig(64),principal=s.loadCoins();s.endParse();
if(orderId!==1n||operationId!==1n||queryId!==1n||principal!==200000000n)throw Error('Unexpected archived refund identity');
const cell=buildV3SettlementStatement({
 marketplace:'kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM',
 vault:'0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd',
 buyer:'0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d',
 orderId,operationId,queryId,principal,
 schemaVersion:2,
 dispatchTemplateHash:'6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee',
 dispatchTransactionHash:'1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6',
 dispatchMessageHash:'0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79',
 receiptTransactionHash:'6037d5a92e7d2c001ae8fcf53e86b783953235d7dccce529c1771ae0a50b7347',
 receiptMessageHash:body[0].hash().toString('hex'),masterchainSeqno:101666015,
 expiresAt:now+900,epoch:1,networkGlobalId:-3});
const boc=cell.toBoc().toString('base64');
const {cell:_,...statement}=inspectTestnetStatementBoc(boc,now);
console.log(JSON.stringify({statement,boc,statementHash:statement.statementHash,evidenceRuns:[46788771529,46794871985,46795110195,46930913212,46933564312],
 c5ActionTemplateBindingVerified:true,authenticatedEvidenceInputHash:binding.committedActionListHash,
 signed:false,approved:false,independentlyVerified:false,liveVaultStateChecked:false,
 operatorCustodyVerified:false,maySign:false,mayBroadcast:false,broadcastAuthorized:false,
 warning:'AUDIT-ONLY TESTNET unsigned common schema-2 statement; never sign or broadcast. Historical evidence does not establish current Vault eligibility or independent signer custody; expires 900 seconds after generation.'},null,2));
