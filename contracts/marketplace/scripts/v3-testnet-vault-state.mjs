// Decode ReserveVaultStorageV3 exactly. Input cells must come from a
// separately authenticated account-state proof; this decoder alone is not one.
import {Dictionary} from "@ton/core";
const hex=n=>n.toString(16).padStart(64,"0");
export function inspectNetworkVaultStorage({code,data,expectedCodeHash,statement,policy,networkGlobalId}){
 if(![-3,-239].includes(networkGlobalId))throw Error("Unsupported Vault network");
 if(!/^[0-9a-f]{64}$/.test(expectedCodeHash??"")||code.hash().toString("hex")!==expectedCodeHash)throw Error("Vault code mismatch");
 const root=data.beginParse(),owner=root.loadAddress().toRawString();
 const identity=root.loadRef().beginParse(),balances=root.loadRef().beginParse(),op=root.loadRef().beginParse();
 const consumed=root.loadDict(Dictionary.Keys.BigUint(256),Dictionary.Values.Bool());root.endParse();
 const funding=identity.loadRef().beginParse(),parties=identity.loadRef().beginParse(),order=identity.loadRef().beginParse();identity.endParse();
 const fundingSource=funding.loadAddress().toRawString(),marketplace=funding.loadAddress().toRawString(),storedNetworkGlobalId=funding.loadInt(32);funding.endParse();
 const verifier=parties.loadAddress().toRawString(),buyer=parties.loadAddress().toRawString();parties.endParse();
 const orderId=order.loadUintBig(64).toString(),paymentHash=hex(order.loadUintBig(256));order.endParse();
 const principal=balances.loadCoins().toString(),available=balances.loadCoins(),inFlight=balances.loadCoins().toString(),paid=balances.loadCoins();const operationalBudget=balances.loadCoins();balances.endParse();
 const operationId=op.loadUintBig(64).toString(),queryId=op.loadUintBig(64).toString(),active=op.loadUintBig(256),dispatchTemplateHash=hex(op.loadUintBig(256)),status=op.loadUint(8),retryCount=op.loadUint(8);op.endParse();
 if(storedNetworkGlobalId!==statement.networkGlobalId||storedNetworkGlobalId!==networkGlobalId||statement.schemaVersion!==2||marketplace!==policy.marketplace||verifier!==policy.verifier||owner!==policy.owner||fundingSource!==policy.fundingSource||/^0+$/.test(paymentHash))throw Error("Vault deployment identity mismatch");
 for(const [k,v] of Object.entries({marketplace,buyer,orderId,principal,operationId,queryId,dispatchTemplateHash}))if(statement[k]!==v)throw Error("Vault statement mismatch: "+k);
 if(status!==2||principal!=="200000000"||inFlight!==statement.settledAmount||available!==0n||paid!==0n||operationalBudget<0n||active!==0n||retryCount>1||consumed.has(BigInt("0x"+statement.statementHash)))throw Error("Vault not eligible for settlement");
 return {networkGlobalId,orderId,paymentHash,operationId,queryId,storageMatched:true,authenticatedAccountState:false,maySign:false};
}

// Preserve the original S08 Testnet storage verifier without relaxing its network pin.
export function inspectVaultStorage(options){
 return inspectNetworkVaultStorage({...options,networkGlobalId:-3});
}
