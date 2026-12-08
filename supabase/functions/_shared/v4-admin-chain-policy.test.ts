import {v4AdminChange,unregisteredReturnEligible,parseV4AdminRate,v4AdminRateWindow} from "./v4-admin-chain-policy.ts";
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

Deno.test("manual V4 rate is exact, bounded, recent and strictly increasing",()=>{
 if(parseV4AdminRate("4.123456")!==4123456n||parseV4AdminRate("1000")!==1000000000n||parseV4AdminRate("0.000001")!==1n)throw Error("Invalid rate encoding");
 for(const value of ["0","1000.000001","4.1234567","-1","1e2","NaN"," 4",4])reject(()=>parseV4AdminRate(value));
 const window=v4AdminRateWindow(990,989,1000);
 if(window.expiresAt!==1290||window.validUntil!==1060)throw Error("Invalid publication window");
 for(const value of [939,989,1001,990.5,"990"])reject(()=>v4AdminRateWindow(value,989,1000));
});
