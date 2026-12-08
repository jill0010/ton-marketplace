import {v4AdminChange,unregisteredReturnEligible} from "./v4-admin-chain-policy.ts";
function reject(fn:()=>unknown){try{fn();}catch{return;}throw Error("Expected rejection");}
Deno.test("owner controls permit only fixed operations and bounded fee",()=>{
 const p=v4AdminChange("purchase",0,1),i=v4AdminChange("intake",1,0),f=v4AdminChange("fee",300,500);
 if(p.opcode!==0x71b0020B||p.target!=="marketplace"||p.bits!==1||i.opcode!==0x71b00407||i.target!=="escrow"||f.opcode!==0x71b00206||f.bits!==16)throw Error("Wrong ABI");
 reject(()=>v4AdminChange("fee",300,501));reject(()=>v4AdminChange("fee",300,-1));
 reject(()=>v4AdminChange("fee",300,3.1));reject(()=>v4AdminChange("purchase",0,2));reject(()=>v4AdminChange("intake",1,1));reject(()=>v4AdminChange("refund",0,1));
});

Deno.test("only authenticated unregistered return-ready custody can prepare owner retry",()=>{
 const rec={status:9,productId:0n,queryId:0n,escrowId:1n};
 if(!unregisteredReturnEligible(rec,true,-1n))throw Error("Expected eligible");
 for(const status of [0,1,2,3,4,5,7,8])if(unregisteredReturnEligible({...rec,status},true,-1n))throw Error("Unexpected state");
 for(const invalid of [{...rec,productId:1n},{...rec,queryId:1n},{...rec,escrowId:0n},{...rec,escrowId:1n<<63n}])if(unregisteredReturnEligible(invalid,true,-1n))throw Error("Unexpected identity");
 if(unregisteredReturnEligible(rec,false,-1n)||unregisteredReturnEligible(rec,true,1n))throw Error("Custody or listing mismatch");
});
