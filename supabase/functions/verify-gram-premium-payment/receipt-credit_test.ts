import { isCreditedUninitializedReceipt as check } from "./receipt-credit.ts";
const amount = 15_050_000_000n;
const tx = { success:true,aborted:true,destroyed:false,orig_status:"uninit",end_status:"uninit",total_fees:9,end_balance:29_359_999_991,in_msg:{bounce:false,bounced:false,value:15_050_000_000},out_msgs:[],compute_phase:{skipped:true,skip_reason:"cskip_no_state"},storage_phase:{fees_collected:9,status_change:"acst_unchanged"},credit_phase:{fees_collected:0,credit:15_050_000_000} };
const center={fee:"9",storage_fee:"9",other_fee:"0"};
function assert(v:boolean){if(!v)throw Error("Unexpected receipt decision")}
Deno.test("full native credit with independently matched storage fee",()=>assert(check(tx,amount,center)));
Deno.test("first credit with zero fees",()=>assert(check({...tx,orig_status:"nonexist",storage_phase:undefined,total_fees:0,end_balance:15_050_000_000},amount,{fee:"0",storage_fee:"0",other_fee:"0"})));
Deno.test("reject mismatched fee, bounce, incomplete credit, non-storage fees, account change, insufficient balance",()=>{
 assert(!check(tx,amount,{...center,storage_fee:"8"}));
 assert(!check({...tx,in_msg:{...tx.in_msg,bounced:true}},amount,center));
 assert(!check({...tx,credit_phase:{...tx.credit_phase,credit:15_049_999_999}},amount,center));
 assert(!check(tx,amount,{...center,other_fee:"1"}));
 assert(!check({...tx,storage_phase:{...tx.storage_phase,status_change:"acst_deleted"}},amount,center));
 assert(!check({...tx,end_balance:1},amount,center));
 assert(!check({...tx,storage_phase:{...tx.storage_phase,fees_due:1}},amount,center));
});
