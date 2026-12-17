// Offline compatibility only: no signer, wallet connection, RPC or transaction.
// Mirrors the supported wallet code catalogue in ton-proof-verify.
import {Buffer} from "node:buffer";
import {contractAddress,WalletContractV1R1,WalletContractV1R2,WalletContractV1R3,WalletContractV2R1,WalletContractV2R2,WalletContractV3R1,WalletContractV3R2,WalletContractV4,WalletContractV5R1} from "npm:@ton/ton@16.3.0";
Deno.test("TON wallet catalogue still constructs deterministic offline state init with patched dependency graph",()=>{
 const classes=[WalletContractV1R1,WalletContractV1R2,WalletContractV1R3,WalletContractV2R1,WalletContractV2R2,WalletContractV3R1,WalletContractV3R2,WalletContractV4,WalletContractV5R1];
 const hashes=new Set<string>();
 for(const Wallet of classes){
  const a=Wallet.create({workchain:0,publicKey:Buffer.alloc(32,1)});
  const b=Wallet.create({workchain:0,publicKey:Buffer.alloc(32,2)});
  if(!a.init?.code||!a.init?.data||!b.init?.code||!b.init?.data)throw Error("Missing state init");
  if(!a.address.equals(contractAddress(0,a.init))||a.address.equals(b.address))throw Error("Invalid address derivation");
  const hash=a.init.code.hash().toString("hex");
  if(hash!==b.init.code.hash().toString("hex"))throw Error("Code depends on key");
  hashes.add(hash);
 }
 if(hashes.size!==classes.length)throw Error("Unexpected duplicate wallet code");
});
