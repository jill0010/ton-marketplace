import {adminEntryMode,matchesAdminWalletProof} from "../src/lib/admin-wallet-admission.ts";
const address="0:"+"a".repeat(64),wallet={address,chain:"-239"};
const proof={success:true,verified:true,address,network:"-239"};
function assert(v:boolean,message:string){if(!v)throw Error(message)}
Deno.test("cached formal account does not switch wallet scan into old proof flow",()=>{
 assert(adminEntryMode({formalActor:"actor",recoveryRequested:false,verifiedWallet:false})==="wallet","old account bypassed wallet login");
 assert(adminEntryMode({formalActor:null,recoveryRequested:true,verifiedWallet:true})==="wallet","missing formal account admitted");
 assert(adminEntryMode({formalActor:"actor",recoveryRequested:true,verifiedWallet:false})==="recovery","explicit recovery unavailable");
 assert(adminEntryMode({formalActor:"actor",recoveryRequested:false,verifiedWallet:true})==="workspace","verified login cannot resume");
});
Deno.test("server proof must match current mainnet wallet",()=>{
 assert(matchesAdminWalletProof(proof,wallet),"valid proof rejected");
 for(const s of [null,{...proof,verified:false},{...proof,success:false},{...proof,network:"-3"},{...proof,address:"0:"+"b".repeat(64)}])assert(!matchesAdminWalletProof(s,wallet),"invalid proof accepted");
 assert(!matchesAdminWalletProof(proof,null),"disconnected wallet accepted");
 assert(!matchesAdminWalletProof(proof,{address,chain:"-3"}),"wrong network accepted");
});
