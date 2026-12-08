// Retired: never send a periodic wallet transaction. Keeping the endpoint
// fail-closed prevents old scheduled callers from spending any TON.
Deno.serve(()=>Response.json({success:false,error:"Periodic on-chain rate publication retired; signed quote integration pending",transactionSubmitted:false},{status:410,headers:{"cache-control":"no-store"}}));
