import {premiumSafeDepth,verifyEvmFastInvoice,reviewEvmFastReceipt,discoverEvmInvoice} from "./v4-premium-evm-proof.ts";
Deno.test("ETH fast proof requires both safe height and at least six latest confirmations",()=>{
 if(!premiumSafeDepth(100n,100n,105n,6))throw Error("six confirmations rejected");
 for(const [block,safe,latest,min] of [[100n,99n,110n,6],[100n,100n,104n,6],[100n,106n,105n,6],[100n,100n,105n,5],[100n,100n,105n,12]] as const){
  if(premiumSafeDepth(block,safe,latest,min))throw Error("unsafe depth accepted");
 }
});
const tx="0x"+"a".repeat(64),old="0x"+"b".repeat(64),replacement="0x"+"c".repeat(64),receiver="0x"+"1".repeat(40),sender="0x"+"2".repeat(40),token="0x"+"3".repeat(40);
const i={network:"ETH",receiver,token_identifier:token,amount_micros:"11500000",created_at:new Date(0).toISOString(),expires_at:new Date(2000000).toISOString()};
Deno.test("dual safe proof, provider disagreement and reorg review",async()=>{
 const saved=["V4_PREMIUM_RPC_ETH","V4_PREMIUM_RPC_ETH_SECONDARY"].map(k=>[k,Deno.env.get(k)] as const);
 Deno.env.set(saved[0][0],"https://one.example");Deno.env.set(saved[1][0],"https://two.example");
 const original=globalThis.fetch;let mode="safe";
 globalThis.fetch=async(input,init)=>{
  const {method,params}=JSON.parse(String((init as {body?:unknown}|undefined)?.body)),secondary=String(input).includes("two.example");
  let result:unknown;
  if(method==="eth_chainId")result="0x1";
  if(method==="eth_getTransactionReceipt")result={transactionHash:tx,status:"0x1",blockHash:old,blockNumber:"0x64",logs:[{address:token,transactionHash:tx,blockHash:old,topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef","0x"+"0".repeat(24)+sender.slice(2),"0x"+"0".repeat(24)+receiver.slice(2)],data:"0x"+(11500000n).toString(16).padStart(64,"0"),logIndex:"0x0"}]};
  if(method==="eth_call")result="0x6";
  if(method==="eth_getBlockByNumber"){
   if(params[0]==="safe")result={number:mode==="unsafe"&&secondary?"0x63":"0x64"};
   else if(params[0]==="latest")result={number:"0x69"};
   else if(params[0]==="finalized")result={number:mode==="finalized"?"0x64":"0x60"};
   else result={number:"0x64",hash:mode==="reorg"||mode==="disagree"&&secondary?replacement:old,timestamp:"0x64"};
  }
  return Response.json({jsonrpc:"2.0",id:1,result});
 };
 try{
  const fast=await verifyEvmFastInvoice(i,tx,6);
  const row={event_id:fast.proof.eventId,block_number:fast.blockNumber,block_hash:old,confirmations:6,evidence:fast.proof};
  if((await reviewEvmFastReceipt(i,row)).state!=="pending")throw Error("not pending");
  mode="finalized";if((await reviewEvmFastReceipt(i,row)).state!=="finalized")throw Error("not finalized");
  mode="reorg";if((await reviewEvmFastReceipt(i,row)).state!=="reorg")throw Error("reorg not detected");
  mode="disagree";let rejected=false;try{await reviewEvmFastReceipt(i,row)}catch{rejected=true}if(!rejected)throw Error("disagreement accepted");
  mode="unsafe";rejected=false;try{await verifyEvmFastInvoice(i,tx,6)}catch{rejected=true}if(!rejected)throw Error("unsafe provider accepted");
 }finally{globalThis.fetch=original;for(const [k,v] of saved){if(v===undefined)Deno.env.delete(k);else Deno.env.set(k,v)}}
});

Deno.test("recent finalized invoice discovery avoids unrelated ancient blocks and preserves exact window",async()=>{
 const saved=["V4_PREMIUM_RPC_ETH","V4_PREMIUM_RPC_ETH_SECONDARY"].map(k=>[k,Deno.env.get(k)] as const);
 Deno.env.set(saved[0][0],"https://one.example");Deno.env.set(saved[1][0],"https://two.example");
 const original=globalThis.fetch,head=26590776n,headTime=1796796887n;
 const stamp=(n:bigint)=>headTime-(head-n)*12n;
 const qty=(n:bigint)=>"0x"+n.toString(16);
 let firstLog:bigint|null=null,lastLog:bigint|null=null;
 globalThis.fetch=async(_input,init)=>{
  const {method,params}=JSON.parse(String((init as {body?:unknown}|undefined)?.body));
  let result:unknown;
  if(method==="eth_chainId")result="0x1";
  else if(method==="eth_getBlockByNumber"){
   const n=params[0]==="finalized"?head:BigInt(params[0]);
   if(n<head-256n||n>head)throw Error("unnecessary historical request");
   result={number:qty(n),timestamp:qty(stamp(n))};
  }else if(method==="eth_getLogs"){
   firstLog=BigInt(params[0].fromBlock);lastLog=BigInt(params[0].toBlock);
   result=[{transactionHash:tx,data:"0x"+(11500000n).toString(16).padStart(64,"0")}];
  }else throw Error("unexpected RPC");
  return Response.json({jsonrpc:"2.0",id:1,result});
 };
 try{
  const from=head-70n,to=head-10n;
  const invoice={...i,created_at:new Date(Number(stamp(from))*1000+1).toISOString(),expires_at:new Date(Number(stamp(to))*1000).toISOString()};
  const r=await discoverEvmInvoice(invoice);
  if(r.hashes.length!==1||r.hashes[0]!==tx||firstLog!==from+1n||lastLog!==to||r.nextBlock!==(to+1n).toString()||!r.complete)throw Error("incorrect discovery window");
 }finally{globalThis.fetch=original;for(const [k,v] of saved){if(v===undefined)Deno.env.delete(k);else Deno.env.set(k,v)}}
});

Deno.test("ETH USDT primary historical eth_call 403 uses fixed raw units but secondary must independently verify exact decimals",async()=>{
 const saved=["V4_PREMIUM_RPC_ETH","V4_PREMIUM_RPC_ETH_SECONDARY"].map(k=>[k,Deno.env.get(k)] as const);
 Deno.env.set(saved[0][0],"https://one.example");Deno.env.set(saved[1][0],"https://two.example");
 const original=globalThis.fetch,official="0xdac17f958d2ee523a2206206994597c13d831ec7";
 let mode="primary403",contract=official;
 globalThis.fetch=async(input,init)=>{
  const {method,params}=JSON.parse(String((init as {body?:unknown}|undefined)?.body)),secondary=String(input).includes("two.example");
  let result:unknown;
  if(method==="eth_chainId")result="0x1";
  else if(method==="eth_getTransactionReceipt")result={transactionHash:tx,status:"0x1",blockHash:old,blockNumber:"0x64",logs:[{address:contract,transactionHash:tx,blockHash:old,topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef","0x"+"0".repeat(24)+sender.slice(2),"0x"+"0".repeat(24)+receiver.slice(2)],data:"0x"+(mode==="wrongAmount"&&secondary?11500001n:11500000n).toString(16).padStart(64,"0"),logIndex:"0x0"}]};
  else if(method==="eth_getBlockByNumber")result=params[0]==="finalized"?{number:"0x65"}:{number:"0x64",hash:old,timestamp:"0x64"};
  else if(method==="eth_call"){
   if(!secondary||mode==="both403")return new Response("",{status:403});
   result=mode==="wrongDecimals"?"0x12":"0x6";
  }else throw Error("unexpected RPC");
  return Response.json({jsonrpc:"2.0",id:1,result});
 };
 try{
  const {verifyEvmInvoice}=await import("./v4-premium-evm-proof.ts");
  const invoice={...i,token_identifier:official};
  if((await verifyEvmInvoice(invoice,tx)).amountMicros!=="11500000")throw Error("fixed amount not accepted");
  for(const variant of ["both403","wrongDecimals","wrongAmount","otherToken"]){
   mode=variant;contract=variant==="otherToken"?token:official;
   let rejected=false;try{await verifyEvmInvoice({...invoice,token_identifier:contract},tx)}catch{rejected=true}
   if(!rejected)throw Error("unsafe fallback "+variant);
  }
 }finally{globalThis.fetch=original;for(const [k,v] of saved){if(v===undefined)Deno.env.delete(k);else Deno.env.set(k,v)}}
});
