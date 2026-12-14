
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { Buffer } from "node:buffer";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import { sha256 } from "npm:@ton/crypto";

import type { Slice, StateInit } from "npm:@ton/core";

import {
  Address,
  Cell,
  contractAddress,
  loadStateInit,
  WalletContractV1R1,
  WalletContractV1R2,
  WalletContractV1R3,
  WalletContractV2R1,
  WalletContractV2R2,
  WalletContractV3R1,
  WalletContractV3R2,
  WalletContractV4 as WalletContractV4R2,
  WalletContractV5R1,
} from "npm:@ton/ton";

// =====================================================
// 1. 基础配置
// =====================================================

const ALLOWED_ORIGINS = new Set([
  "https://ton-marketplace-cvj.pages.dev",
  "https://freegment.com",
]);

// The origin is already checked against the exact allowlist. Local development retains the legacy proof domain.
function expectedProofDomain(origin: string): string {
  return origin === "https://freegment.com" ? "freegment.com" : "ton-marketplace-cvj.pages.dev";
}
const EXPECTED_NETWORK = "-239";

const MAX_PROOF_AGE_SECONDS = 600;
const MAX_BODY_BYTES = 200000;
const MAX_STATE_INIT_LENGTH = 100000;

const corsHeaders = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
});

function jsonResponse(
  data: Record<string, unknown>,
  status: number,
  origin: string,
) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders(origin),
  });
}

// =====================================================
// 2. 标准钱包版本及公钥解析
// =====================================================

function loadV1(cs: Slice): Buffer {
  cs.loadUint(32);
  return cs.loadBuffer(32);
}

function loadV2(cs: Slice): Buffer {
  cs.loadUint(32);
  return cs.loadBuffer(32);
}

function loadV3(cs: Slice): Buffer {
  cs.loadUint(32);
  cs.loadUint(32);
  return cs.loadBuffer(32);
}

function loadV4(cs: Slice): Buffer {
  cs.loadUint(32);
  cs.loadUint(32);
  return cs.loadBuffer(32);
}

function loadV5(cs: Slice): Buffer {
  cs.loadBoolean();
  cs.loadUint(32);
  cs.loadUint(32);
  return cs.loadBuffer(32);
}

const knownWallets = [
  {
    version: "V1R1",
    contract: WalletContractV1R1,
    load: loadV1,
  },
  {
    version: "V1R2",
    contract: WalletContractV1R2,
    load: loadV1,
  },
  {
    version: "V1R3",
    contract: WalletContractV1R3,
    load: loadV1,
  },
  {
    version: "V2R1",
    contract: WalletContractV2R1,
    load: loadV2,
  },
  {
    version: "V2R2",
    contract: WalletContractV2R2,
    load: loadV2,
  },
  {
    version: "V3R1",
    contract: WalletContractV3R1,
    load: loadV3,
  },
  {
    version: "V3R2",
    contract: WalletContractV3R2,
    load: loadV3,
  },
  {
    version: "V4R2",
    contract: WalletContractV4R2,
    load: loadV4,
  },
  {
    version: "V5R1",
    contract: WalletContractV5R1,
    load: loadV5,
  },
].map(({ version, contract, load }) => ({
  version,
  code: contract.create({
    workchain: 0,
    publicKey: Buffer.alloc(32),
  }).init.code,
  load,
}));

function tryExtractPublicKey(
  stateInit: StateInit,
): {
  publicKey: Buffer;
  version: string;
} | null {
  if (!stateInit.code || !stateInit.data) {
    return null;
  }

  for (const wallet of knownWallets) {
    try {
      if (!wallet.code.equals(stateInit.code)) {
        continue;
      }

      const publicKey = wallet.load(
        stateInit.data.beginParse(),
      );

      if (publicKey.length !== 32) {
        return null;
      }

      return {
        publicKey,
        version: wallet.version,
      };
    } catch {
      // 当前版本不匹配，继续检查其他版本
    }
  }

  return null;
}


import {signVerify} from "npm:@ton/crypto";
// TON Connect signData text digest; not a transaction signature.
// https://docs.ton.org/applications/ton-connect/how-to/sign-data
export async function verifyAdminSignData(result:unknown, stateInitBase64:unknown, expected:{wallet:string;domain:string;text:string;issuedAt:number}, now=Math.floor(Date.now()/1000)):Promise<boolean>{
 try{
  if(!result||typeof result!=="object"||typeof stateInitBase64!=="string"||stateInitBase64.length>MAX_STATE_INIT_LENGTH)return false;
  const r=result as Record<string,unknown>,p=r.payload as Record<string,unknown>|null;
  if(r.address!==expected.wallet||r.domain!==expected.domain||typeof r.timestamp!=="number"||!Number.isSafeInteger(r.timestamp)||r.timestamp<expected.issuedAt-5||r.timestamp>now+5||now-r.timestamp>180||!p||p.type!=="text"||p.text!==expected.text||typeof r.signature!=="string"||r.signature.length>128)return false;
  const address=Address.parse(expected.wallet);
  if(address.workChain!==0||address.toRawString()!==expected.wallet)return false;
  const init=loadStateInit(Cell.fromBase64(stateInitBase64).beginParse());
  if(!contractAddress(address.workChain,init).equals(address))return false;
  const key=tryExtractPublicKey(init);
  if(!key)return false;
  const signature=Buffer.from(r.signature,"base64");
  if(signature.length!==64||signature.toString("base64")!==r.signature)return false;
  const wc=Buffer.alloc(4),domain=Buffer.from(expected.domain,"utf8"),dl=Buffer.alloc(4),ts=Buffer.alloc(8),data=Buffer.from(expected.text,"utf8"),len=Buffer.alloc(4);
  wc.writeInt32BE(address.workChain);dl.writeUInt32BE(domain.length);ts.writeBigUInt64BE(BigInt(r.timestamp));len.writeUInt32BE(data.length);
  const digest=Buffer.from(await sha256(Buffer.concat([Buffer.from([255,255]),Buffer.from("ton-connect/sign-data/"),wc,address.hash,dl,domain,ts,Buffer.from("txt"),len,data])));
  return signVerify(digest,signature,key.publicKey);
 }catch{return false}
}

if(import.meta.main)Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin")??"";
 if(!ALLOWED_ORIGINS.has(origin))return new Response("Forbidden",{status:403});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders(origin)});
 if(req.method!=="POST")return jsonResponse({success:false},405,origin);
 const deny=()=>jsonResponse({success:false,error:"ADMIN_WALLET_SIGNATURE_REJECTED"},403,origin);
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  const bearer=req.headers.get("authorization")??"";
  if(!url||!anon||!service||!/^Bearer [A-Za-z0-9._-]+$/.test(bearer)||bearer.length>10000)return deny();
  const raw=await req.text();if(new TextEncoder().encode(raw).length>MAX_BODY_BYTES)return jsonResponse({success:false},413,origin);
  const body=JSON.parse(raw);
  if(typeof body?.nonce!=="string"||! /^[0-9a-f]{64}$/.test(body.nonce))return deny();
  const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
  const caller=createClient(url,anon,{...options,global:{headers:{Authorization:bearer}}});
  const ctx=await caller.rpc("v4_ops_wallet_step_context",{p_nonce:body.nonce});
  const c=ctx.data;
  if(ctx.error||typeof c?.actor!=="string"||typeof c.session!=="string"||typeof c.wallet!=="string"||typeof c.text!=="string"||typeof c.issued_at!=="number")return deny();
  if(!await verifyAdminSignData(body.result,body.state_init,{wallet:c.wallet,domain:expectedProofDomain(origin),text:c.text,issuedAt:c.issued_at}))return deny();
  const admin=createClient(url,service,options);
  const used=await admin.rpc("v4_ops_wallet_step_consume",{p_actor:c.actor,p_session:c.session,p_nonce:body.nonce,p_wallet:c.wallet});
  if(used.error||used.data!==true)return deny();
  return jsonResponse({success:true},200,origin);
 }catch{return deny()}
});
