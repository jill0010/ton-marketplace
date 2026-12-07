import {Address,beginCell,Cell,SendMode,internal} from "npm:@ton/core@0.63.1";
import {TonClient,WalletContractV5R1} from "npm:@ton/ton@16.3.0";
import {keyPairFromSeed} from "npm:@ton/crypto@3.3.0";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {Buffer} from "node:buffer";
import {selectTonUsdtRate} from "../_shared/v4-ton-usdt-rate.ts";
const RAW=/^0:[0-9a-f]{64}$/;
const HASH=/^[0-9a-f]{64}$/;
const legacy=["0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5","0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f"];
function reply(status:number,value:Record<string,unknown>){return new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json","cache-control":"no-store"}})}
async function authorized(request:Request){
 const provided=request.headers.get("x-v4-oracle-token"),secret=Deno.env.get("V4_ORACLE_OPERATOR_TOKEN");
 if(!provided||!secret||provided.length<32||provided.length>256||secret.length<32||secret.length>256||secret===Deno.env.get("V3_MAINNET_SETTLEMENT_OPERATOR_TOKEN")||secret===Deno.env.get("V4_MAINNET_SETTLEMENT_OPERATOR_TOKEN"))return false;
 const [a,b]=await Promise.all([provided,secret].map(v=>crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))));
 const aa=new Uint8Array(a),bb=new Uint8Array(b);let n=0;for(let i=0;i<aa.length;i++)n|=aa[i]^bb[i];return n===0;
}
async function get(url:string){
 const res=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(8000),headers:{"accept":"application/json"}});
 if(!res.ok)throw Error("Spot source unavailable");
 return await res.json();
}
async function marketRate(){
 const [okx,bybit]=await Promise.all([
  get("https://www.okx.com/api/v5/market/ticker?instId=TON-USDT"),
  get("https://api.bybit.com/v5/market/recent-trade?category=spot&symbol=TONUSDT&limit=1")
 ]);
 const a=okx.data?.[0],b=bybit.result?.list?.[0];
 if(okx.code!=="0"||a?.instId!=="TON-USDT"||bybit.retCode!==0||b?.symbol!=="TONUSDT")throw Error("Wrong spot instrument");
 return selectTonUsdtRate({price:a.last,timestampMs:Number(a.ts)},{price:b.price,timestampMs:Number(b.time)},Date.now());
}
Deno.serve(async request=>{
 try{
  if(request.method!=="POST"||request.headers.has("origin")||!await authorized(request))return reply(403,{success:false,error:"Unauthorized oracle"});
  if(Deno.env.get("V4_ORACLE_PUBLISH_APPROVED")!=="true")return reply(503,{success:false,error:"Oracle publication disabled"});
  const body=await request.text();
  if(body!=="{}")return reply(400,{success:false,error:"Oracle accepts no client rate or destination"});
  const market=Address.parse(Deno.env.get("V4_MAINNET_MARKETPLACE_ADDRESS")??"");
  const oracle=Address.parse(Deno.env.get("V4_MAINNET_ORACLE_ADDRESS")??"");
  const m=market.toRawString(),o=oracle.toRawString(),hash=Deno.env.get("V4_MAINNET_MARKETPLACE_CODE_HASH");
  if(!RAW.test(m)||!RAW.test(o)||legacy.includes(m)||legacy.includes(o)||m===o||!HASH.test(hash??""))throw Error("Invalid oracle deployment");
  const rpc=Deno.env.get("TONCENTER_MAINNET_API_KEY");
  if(!rpc)throw Error("Missing RPC key");
  const client=new TonClient({endpoint:"https://toncenter.com/api/v2/jsonRPC",apiKey:rpc});
  const [state,version,owner,escrow,bound,previous]=await Promise.all([
   client.getContractState(market),client.runMethod(market,"listingLifecycleVersionV4"),client.runMethod(market,"ownerV2"),
   client.runMethod(market,"escrowV2"),client.runMethod(market,"priceOracleAddressV4"),client.runMethod(market,"tonUsdtRateObservedAtV4")
  ]);
  const cells=state.code?Cell.fromBoc(state.code):[];
  if(state.state!=="active"||cells.length!==1||cells[0].hash().toString("hex")!==hash||version.stack.readNumber()!==4||
    !bound.stack.readAddress().equals(oracle)||owner.stack.readAddress().equals(oracle)||escrow.stack.readAddress().equals(oracle))
   throw Error("Oracle contract binding mismatch");
  const last=previous.stack.readNumber();
  if(!Number.isSafeInteger(last)||last<0)throw Error("Invalid previous rate timestamp");
  const quote=await marketRate();
  if(quote.observedAt<=last+60)return reply(200,{success:true,marketplace:m,submitted:false,reason:"recent observation"});
  if(quote.expiresAt<=Math.floor(Date.now()/1000)+30)throw Error("Rate expires before delivery");
  const seed=Deno.env.get("V4_ORACLE_WALLET_SEED_HEX");
  if(!HASH.test(seed??""))throw Error("Dedicated oracle wallet key missing");
  const key=keyPairFromSeed(Buffer.from(seed!,"hex"));
  const wallet=WalletContractV5R1.create({workchain:0,publicKey:key.publicKey});
  if(!wallet.address.equals(oracle))throw Error("Oracle wallet key mismatch");
  const walletState=await client.getContractState(oracle);
  if(walletState.state!=="active"||walletState.balance<100000000n)throw Error("Oracle wallet not active or funded");
  const signer=client.open(wallet),seqno=await signer.getSeqno();
  if(!Number.isSafeInteger(seqno)||seqno<0||seqno>0xffffffff)throw Error("Invalid oracle sequence");
  const url=Deno.env.get("SUPABASE_URL"),dbKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(url!=="https://qmvvlkierfiogituccbo.supabase.co"||!dbKey)throw Error("Missing oracle database binding");
  const admin=createClient(url,dbKey,{auth:{persistSession:false,autoRefreshToken:false}});
  // Persist before sending. Concurrent ticks cannot reuse the same wallet sequence.
  // Unknown submissions stay locked until the wallet sequence advances.
  const claim=await admin.from("marketplace_v4_oracle_attempts").insert({wallet_raw:o,wallet_seqno:seqno,
    marketplace_raw:m,observed_at_seconds:quote.observedAt,rate_micros:quote.rateMicros});
  if(claim.error)throw Error("Oracle sequence already claimed or database unavailable");
  const message=beginCell().storeUint(0x71b00209,32).storeUint(BigInt(quote.rateMicros),64).storeUint(quote.observedAt,32).storeUint(quote.expiresAt,32).endCell();
  await signer.sendTransfer({seqno,secretKey:key.secretKey,sendMode:SendMode.PAY_GAS_SEPARATELY,
   messages:[internal({to:market,value:50000000n,bounce:true,body:message})]});
  return reply(200,{success:true,marketplace:m,submitted:true,observed_at:quote.observedAt,expires_at:quote.expiresAt,finalized:false});
 }catch{return reply(503,{success:false,error:"Oracle observation or publication unavailable"});}
});
