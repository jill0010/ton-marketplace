import {v4AdminChange} from "./v4-admin-chain-policy.ts";
function reject(fn:()=>unknown){try{fn();}catch{return;}throw Error("Expected rejection");}
Deno.test("owner controls permit only fixed operations and bounded fee",()=>{
 const p=v4AdminChange("purchase",0,1),i=v4AdminChange("intake",1,0),f=v4AdminChange("fee",300,500);
 if(p.opcode!==0x71b0020B||p.target!=="marketplace"||p.bits!==1||i.opcode!==0x71b00407||i.target!=="escrow"||f.opcode!==0x71b00206||f.bits!==16)throw Error("Wrong ABI");
 reject(()=>v4AdminChange("fee",300,501));reject(()=>v4AdminChange("fee",300,-1));
 reject(()=>v4AdminChange("fee",300,3.1));reject(()=>v4AdminChange("purchase",0,2));reject(()=>v4AdminChange("intake",1,1));reject(()=>v4AdminChange("refund",0,1));
});
