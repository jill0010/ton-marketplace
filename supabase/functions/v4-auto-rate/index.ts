// Isolated automated rate publisher. No arbitrary recipient, amount, body,
// wallet, quote, or network supplied by the caller.
import {Address,Cell,beginCell,internal,SendMode} from "npm:@ton/core@0.63.1";
import {TonClient,WalletContractV5R1} from "npm:@ton/ton@16.3.0";
import {keyPairFromSeed} from "npm:@ton/crypto@3.3.0";
import {Buffer} from "node:buffer";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {getV4MainnetBinding,v4MainnetReleaseReady} from "../_shared/marketplace-v4-release.ts";
import {v4ControlAllows} from "../_shared/v4-admin-control.ts";
import {deriveV4AutoRate,autoRateDue} from "../_shared/v4-auto-rate-policy.ts";
async function tokenMatches(a:string|null,b:string|undefined){
 if(!a||!b||a.length<48||b.length<48||a.length>256||b.length>256)return false;
 const enc=new TextEncoder(),[x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest("SHA-256",enc.encode(v))));
 const aa=new Uint8Array(x),bb=new Uint8Array(y);let diff=0;
 for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];return diff===0;
}
async function spot(url:string){
 const res=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(8000),headers:{accept:"application/json","cache-control":"no-cache"}});
 if(!res.ok)throw Error("Spot source unavailable");
 return await res.json();
}
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
 try{
  if(req.method!=="POST"||req.headers.has("origin")||!await tokenMatches(req.headers.get("x-v4-auto-rate-token"),Deno.env.get("V4_AUTO_RATE_TOKEN")))return reply(403,{success:false});
  if((await req.text())!=="{}")return reply(400,{success:false});
  const binding=getV4MainnetBinding();
  if(!binding||!v4MainnetReleaseReady(k=>Deno.env.get(k))||Deno.env.get("V4_AUTO_RATE_PUBLICATION_APPROVED")!=="true")return reply(503,{success:false,error:"Rate release closed"});
  if(!await v4ControlAllows("rate"))return reply(409,{success:false,error:"Rate paused"});
  const rpcKey=Deno.env.get("TONCENTER_MAINNET_API_KEY"),url=Deno.env.get("SUPABASE_URL"),dbKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!rpcKey||!url||!dbKey)throw Error("Configuration missing");
  const client=new TonClient({endpoint:"https://toncenter.com/api/v2/jsonRPC",apiKey:rpcKey,timeout:12000});
  const market=Address.parse(binding.marketplace),escrow=Address.parse(binding.escrow);
  const state=await client.getContractState(market);
  if(state.state!=="active"||!state.code||!state.data||! /^[0-9a-f]{64}$/.test(binding.marketplaceCodeHash))throw Error("Unbound marketplace");
  const code=Cell.fromBoc(state.code),data=Cell.fromBoc(state.data);
  if(code.length!==1||data.length!==1||code[0].hash().toString("hex")!==binding.marketplaceCodeHash)throw Error("Marketplace code mismatch");
  const root=data[0].beginParse();
  if(!root.loadAddress().equals(Address.parse(binding.owner))||!root.loadAddress().equals(escrow))throw Error("Marketplace binding mismatch");
  async function getter(name:string){return (await client.runMethod(market,name)).stack;}
  async function rateState(){
   const [p,o,r,t,e]=await Promise.all(["unifiedListingProtocolV4","priceOracleAddressV4","tonUsdtRateMicrosV4","tonUsdtRateObservedAtV4","tonUsdtRateExpiresAtV4"].map(getter));
   const oracle=o.readAddressOpt(),micros=r.readBigNumber(),observed=t.readNumber(),expiry=e.readNumber();
   if(p.readNumber()!==1||!oracle||micros<0n||micros>1000000000n||!Number.isSafeInteger(observed)||observed<0||observed>0xffffffff||!Number.isSafeInteger(expiry)||expiry<0||expiry>0xffffffff)throw Error("Oracle state invalid");
   return {oracle,micros,observed,expiry};
  }
  const current=await rateState(),now=Math.floor(Date.now()/1000);
  if(!autoRateDue(current.expiry,now))return reply(200,{success:true,state:"not_due",transactionSubmitted:false});
  const seed=Deno.env.get("V4_AUTO_RATE_ORACLE_SEED_HEX");
  if(!seed||! /^[0-9a-f]{64}$/i.test(seed))throw Error("Dedicated oracle unavailable");
  const pair=keyPairFromSeed(Buffer.from(seed,"hex"));
  const wallet=WalletContractV5R1.create({workchain:0,publicKey:pair.publicKey});
  if(!wallet.address.equals(current.oracle)||[binding.owner,binding.treasury,binding.escrow,binding.marketplace,binding.verifier,binding.coordinator].some(a=>wallet.address.equals(Address.parse(a))))throw Error("Dedicated oracle identity mismatch");
  if(!await client.isContractDeployed(wallet.address))throw Error("Oracle wallet not deployed");
  const signer=client.open(wallet),seqno=await signer.getSeqno();
  if(!Number.isSafeInteger(seqno)||seqno<0||seqno>0xffffffff||await client.getBalance(wallet.address)<100000000n)throw Error("Oracle wallet unavailable");
  const db=createClient(url,dbKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:prior,error:pe}=await db.from("v4_auto_rate_attempts").select("id,oracle_raw,wallet_seqno,rate_micros,observed_at_epoch,expires_at_epoch").eq("marketplace_raw",market.toRawString()).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(1).maybeSingle();
  if(pe)throw Error("Rate lane unavailable");
  if(prior&&(prior.oracle_raw!==wallet.address.toRawString()||seqno!==Number(prior.wallet_seqno)+1||current.observed!==Number(prior.observed_at_epoch)||current.expiry!==Number(prior.expires_at_epoch)||(current.expiry>now&&current.micros!==BigInt(prior.rate_micros))))return reply(409,{success:false,error:"Prior publication requires review"});
  const [okx,bybit]=await Promise.all([spot("https://www.okx.com/api/v5/market/ticker?instId=TON-USDT"),spot("https://api.bybit.com/v5/market/orderbook?category=spot&symbol=TONUSDT&limit=1")]);
  // Compare to the last known accepted rate even after its on-chain getter expires.
  // No automatic bootstrap without a prior manual on-chain rate.
  const baseline=current.micros>0n?current.micros:prior?BigInt(prior.rate_micros):0n;
  if(baseline<=0n)throw Error("Manual initial rate required");
  const quote=deriveV4AutoRate(okx,bybit,Date.now(),baseline,current.observed);
  const latest=await rateState();
  if(!latest.oracle.equals(current.oracle)||latest.observed!==current.observed||latest.expiry!==current.expiry||await signer.getSeqno()!==seqno||!await v4ControlAllows("rate")||Math.floor(Date.now()/1000)-quote.observedAt>60)throw Error("Rate state changed");
  const {data:claimed,error:ce}=await db.rpc("v4_claim_auto_rate",{p_marketplace:market.toRawString(),p_oracle:wallet.address.toRawString(),p_seqno:seqno,p_rate:quote.micros.toString(),p_observed:quote.observedAt,p_previous:prior?.id??null});
  if(ce||claimed!==true)return reply(409,{success:false,error:"Rate lane already claimed or paused"});
  const body=beginCell().storeUint(0x71b00209,32).storeUint(quote.micros,64).storeUint(quote.observedAt,32).storeUint(quote.expiresAt,32).endCell();
  await signer.sendTransfer({seqno,secretKey:pair.secretKey,timeout:Math.min(Math.floor(Date.now()/1000)+60,quote.observedAt+110),sendMode:SendMode.PAY_GAS_SEPARATELY,messages:[internal({to:market,value:20000000n,bounce:true,body})]});
  return reply(200,{success:true,state:"submitted_unconfirmed",transactionSubmitted:true,observedAt:quote.observedAt,expiresAt:quote.expiresAt,masterchainFinalized:false});
 }catch{return reply(503,{success:false,error:"Rate publication unavailable or unconfirmed; check operator status"});}
});
