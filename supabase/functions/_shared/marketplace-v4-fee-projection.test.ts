import {v4FeeAmounts,validateV4FeeSnapshot,catalogMutation} from "./marketplace-v4-fee-projection.ts";
function eq(a:unknown,b:unknown){if(a!==b)throw Error("Expected "+String(b)+" got "+String(a));}
function rejects(fn:()=>unknown){let ok=false;try{fn();}catch{ok=true;}if(!ok)throw Error("Expected rejection");}
Deno.test("V4 fee boundaries, exact floor and buyer total",()=>{
  for(const bps of [0,1,300,500]){
    const v=v4FeeAmounts("100000000001",bps);
    eq(v.platformFeeNano,(100000000001n*BigInt(bps)/10000n).toString());
    eq(BigInt(v.platformFeeNano)+BigInt(v.sellerProceedsNano),100000000001n);
    eq(v.totalNano,"100200000001");
  }
  eq(v4FeeAmounts("101",500).platformFeeNano,"5");
  for(const bps of [-1,501,1.1,NaN])rejects(()=>v4FeeAmounts("100",bps));
});
Deno.test("V4 immutable snapshot accepts zero and rejects incorrect split; never finalizes",()=>{
  const s={grossNano:"1000000000",feeBps:0,feeRoundingVersion:1,platformFeeNano:"0",sellerProceedsNano:"1000000000",processingReserveNano:"200000000"};
  eq(validateV4FeeSnapshot(s).platformReceiptRequired,false);
  eq(validateV4FeeSnapshot(s).mayFinalize,false);
  eq(validateV4FeeSnapshot({...s,feeBps:500,platformFeeNano:"50000000",sellerProceedsNano:"950000000"}).platformReceiptRequired,true);
  rejects(()=>validateV4FeeSnapshot({...s,feeBps:300}));
  rejects(()=>validateV4FeeSnapshot({...s,feeRoundingVersion:2}));
});
Deno.test("V4 projection never reopens terminal rows or touches order-bound listings",()=>{
  const row={status:"listed",price:"265"};
  const chain={product_status:2,escrow_status:1,has_order:false,price_nano:"100000000001"};
  eq(catalogMutation(row,chain)?.price,"100.000000001");
  eq(catalogMutation(row,{...chain,product_status:5,escrow_status:5})?.status,"delisted");
  eq(catalogMutation(row,{...chain,product_status:6}),null);
  eq(catalogMutation(row,{...chain,has_order:true}),null);
  eq(catalogMutation({...row,status:"sold"},chain),null);
  eq(catalogMutation({...row,status:"delisted"},chain),null);
});
