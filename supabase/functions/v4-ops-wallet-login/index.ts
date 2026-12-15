
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { Buffer } from "node:buffer";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import { sha256 } from "npm:@ton/crypto";

import type { Slice, StateInit } from "npm:@ton/core";

import {
  Address,
  Cell,
  contractAddress,
  domainSignVerify,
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

// =====================================================
// 3. Supabase 匿名用户身份验证
// =====================================================

// =====================================================
// 4. TON Proof 参数验证
// =====================================================

interface VerifiedInput {
  address: string;
  network: string;
  publicKey?: string;
  timestamp: number;
  domain: string;
  domainLength: number;
  payload: string;
  signature: Buffer;
  stateInitBase64: string;
}

function validateRequest(body: unknown, expectedDomain: string): VerifiedInput {
  if (!body || typeof body !== "object") {
    throw new Error("Invalid request body");
  }

  const data = body as Record<string, unknown>;

  const proof = data.proof as
    | Record<string, unknown>
    | null;

  if (!proof || typeof proof !== "object") {
    throw new Error("Missing TON proof");
  }

  if (
    typeof data.address !== "string" ||
    data.address.length > 100 ||
    !/^-?\d+:[0-9a-fA-F]{64}$/.test(data.address)
  ) {
    throw new Error("Invalid wallet address");
  }

  if (data.network !== EXPECTED_NETWORK) {
    throw new Error("Unsupported TON network");
  }

  if (
    data.public_key !== undefined &&
    (
      typeof data.public_key !== "string" ||
      !/^[0-9a-fA-F]{64}$/.test(data.public_key)
    )
  ) {
    throw new Error("Invalid public key");
  }

  const timestamp =
    typeof proof.timestamp === "number"
      ? proof.timestamp
      : typeof proof.timestamp === "string" &&
          /^\d+$/.test(proof.timestamp)
        ? Number(proof.timestamp)
        : NaN;

  if (
    !Number.isSafeInteger(timestamp) ||
    timestamp <= 0
  ) {
    throw new Error("Invalid proof timestamp");
  }

  const domain = proof.domain as
    | Record<string, unknown>
    | null;

  if (
    !domain ||
    typeof domain !== "object" ||
    typeof domain.value !== "string" ||
    typeof domain.lengthBytes !== "number" ||
    !Number.isSafeInteger(domain.lengthBytes)
  ) {
    throw new Error("Invalid proof domain");
  }

  const domainBytes = new TextEncoder().encode(
    domain.value,
  );

  if (
    domain.value !== expectedDomain ||
    domainBytes.length !== domain.lengthBytes ||
    domainBytes.length > 128
  ) {
    throw new Error("Domain verification failed");
  }

  if (
    typeof proof.payload !== "string" ||
    !/^[0-9a-f]{64}$/.test(proof.payload)
  ) {
    throw new Error("Invalid challenge payload");
  }

  const payloadBytes = new TextEncoder().encode(
    proof.payload,
  );

  if (
    payloadBytes.length > 128 ||
    domainBytes.length + payloadBytes.length > 222
  ) {
    throw new Error("Proof payload too large");
  }

  if (
    typeof proof.signature !== "string" ||
    proof.signature.length === 0 ||
    proof.signature.length > 256 ||
    typeof proof.state_init !== "string" ||
    proof.state_init.length === 0 ||
    proof.state_init.length > MAX_STATE_INIT_LENGTH
  ) {
    throw new Error("Invalid signature or StateInit");
  }

  const signature = Buffer.from(
    proof.signature,
    "base64",
  );

  if (
    signature.length !== 64 ||
    signature.toString("base64") !== proof.signature
  ) {
    throw new Error("Invalid signature encoding");
  }

  const now = Math.floor(Date.now() / 1000);

  if (
    Math.abs(now - timestamp) >
    MAX_PROOF_AGE_SECONDS
  ) {
    throw new Error("Proof timestamp expired");
  }

  return {
    address: data.address,
    network: EXPECTED_NETWORK,
    publicKey:
      typeof data.public_key === "string"
        ? data.public_key
        : undefined,
    timestamp,
    domain: domain.value,
    domainLength: domain.lengthBytes,
    payload: proof.payload,
    signature,
    stateInitBase64: proof.state_init,
  };
}

// =====================================================
// 5. TON Proof 密码学验证
// =====================================================

async function verifyTonProof(
  input: VerifiedInput,
): Promise<{
  address: string;
  walletVersion: string;
}> {
  const stateInitCell = Cell.fromBase64(
    input.stateInitBase64,
  );

  const stateInit = loadStateInit(
    stateInitCell.beginParse(),
  );

  const wantedAddress = Address.parse(
    input.address,
  );

  if (wantedAddress.workChain !== 0) {
    throw new Error("Unsupported wallet workchain");
  }

  const derivedAddress = contractAddress(
    wantedAddress.workChain,
    stateInit,
  );

  if (!derivedAddress.equals(wantedAddress)) {
    throw new Error("Wallet StateInit address mismatch");
  }

  const extracted = tryExtractPublicKey(
    stateInit,
  );

  if (!extracted) {
    throw new Error(
      "Unsupported wallet contract version",
    );
  }

  const publicKey = extracted.publicKey;

  if (input.publicKey !== undefined) {
    const suppliedKey = Buffer.from(
      input.publicKey,
      "hex",
    );

    if (!publicKey.equals(suppliedKey)) {
      throw new Error("Wallet public key mismatch");
    }
  }

  const workchain = Buffer.alloc(4);

  workchain.writeInt32BE(
    wantedAddress.workChain,
    0,
  );

  const domainLength = Buffer.alloc(4);

  domainLength.writeUInt32LE(
    input.domainLength,
    0,
  );

  const timestamp = Buffer.alloc(8);

  timestamp.writeBigUInt64LE(
    BigInt(input.timestamp),
    0,
  );

  const domainBytes = Buffer.from(
    input.domain,
    "utf8",
  );

  const payloadBytes = Buffer.from(
    input.payload,
    "utf8",
  );

  const message = Buffer.concat([
    Buffer.from("ton-proof-item-v2/", "utf8"),
    workchain,
    wantedAddress.hash,
    domainLength,
    domainBytes,
    timestamp,
    payloadBytes,
  ]);

  const messageHash = Buffer.from(
    await sha256(message),
  );

  const fullMessage = Buffer.concat([
    Buffer.from([0xff, 0xff]),
    Buffer.from("ton-connect", "utf8"),
    messageHash,
  ]);

  const digest = Buffer.from(
    await sha256(fullMessage),
  );

  const valid = await domainSignVerify({
    data: digest,
    signature: input.signature,
    publicKey,
    domain: {
      type: "empty",
    },
  });

  if (!valid) {
    throw new Error("TON wallet signature invalid");
  }

  return {
    address: wantedAddress.toRawString(),
    walletVersion: extracted.version,
  };
}


// Native session is delivered only after the configured proof mode and database binding succeed.
// Existing members keep their normal login. First employee enrollment requires a separate wallet-bound invitation reservation and atomic bind.
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin")??"";
 if(!ALLOWED_ORIGINS.has(origin))return new Response("Forbidden",{status:403});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders(origin)});
 if(req.method!=="POST")return jsonResponse({success:false},405,origin);
 const deny=()=>jsonResponse({success:false,error:"WALLET_LOGIN_FAILED"},403,origin);
 let authClient:ReturnType<typeof createClient>|undefined;
 let authenticated=false,deliver=false;
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  const bearer=req.headers.get("authorization")??"";
  if(!url||!anon||!service||!/^Bearer [A-Za-z0-9._-]+$/.test(bearer)||bearer.length>10000)return deny();
  const raw=await req.text();
  if(new TextEncoder().encode(raw).length>MAX_BODY_BYTES)return jsonResponse({success:false},413,origin);
  const body=JSON.parse(raw);
  const input=validateRequest(body,expectedProofDomain(origin));
  const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
  const caller=createClient(url,anon,{...options,global:{headers:{Authorization:bearer}}});
  const admin=createClient(url,service,options);
  const ctx=await caller.rpc("v4_ops_wallet_login_context",{p_payload:input.payload});
  if(ctx.error||typeof ctx.data?.actor!=="string"||typeof ctx.data?.session!=="string")return deny();
  const walletOnly=ctx.data.wallet_only===true;
  if(!walletOnly&&(typeof body?.code!=="string"||!/^\d{6}$/.test(body.code)))return deny();
  const verified=await verifyTonProof(input);
  // Only this cryptographic verifier can reserve an employee activation.
  // Never expose the internal account alias, reservation or Auth magic link.
  if(body.invitation!==undefined){
   if(!walletOnly||typeof body.invitation!=="string"||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(body.invitation))return deny();
   const reserved=await admin.rpc("v4_ops_employee_activation_reserve",{p_actor:ctx.data.actor,p_session:ctx.data.session,p_payload:input.payload,p_wallet:verified.address,p_version:verified.walletVersion,p_invite:body.invitation});
   const a=reserved.data;
   if(reserved.error||typeof a?.ticket!=="string"||typeof a?.account_email!=="string"||!/^employee-[0-9a-f-]{36}@wallet\.freegment\.invalid$/.test(a.account_email))return deny();
   const created=await admin.auth.admin.createUser({email:a.account_email,email_confirm:true});
   const employee=created.data.user;
   if(created.error||!employee||employee.email!==a.account_email||employee.is_anonymous!==false)return deny();
   const link=await admin.auth.admin.generateLink({type:"magiclink",email:a.account_email});
   if(link.error||link.data.user?.id!==employee.id||!link.data.properties?.hashed_token)return deny();
   authClient=createClient(url,anon,options);
   const login=await authClient.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:"email"});
   const session=login.data.session;
   authenticated=!!session;
   if(login.error||!session||login.data.user?.id!==employee.id||session.user.id!==employee.id)return deny();
   const assurance=await authClient.auth.mfa.getAuthenticatorAssuranceLevel();
   if(assurance.error||assurance.data.currentLevel!=="aal1")return deny();
   const bound=await fetch(url+"/rest/v1/rpc/v4_ops_employee_activation_bind",{
    method:"POST",redirect:"error",headers:{apikey:anon,authorization:"Bearer "+session.access_token,"content-type":"application/json"},
    body:JSON.stringify({p_ticket:a.ticket}),signal:AbortSignal.timeout(15000)
   });
   if(!bound.ok||await bound.json()!==true)return deny();
   deliver=true;
   return jsonResponse({success:true,address:verified.address,wallet_only:true,access_token:session.access_token,refresh_token:session.refresh_token},200,origin);
  }
  const consumed=await admin.rpc("v4_ops_wallet_login_consume",{p_actor:ctx.data.actor,p_session:ctx.data.session,p_payload:input.payload,p_wallet:verified.address,p_version:verified.walletVersion});
  const c=consumed.data;
  if(consumed.error||typeof c?.actor!=="string"||typeof c?.ticket!=="string"||(c.wallet_only===true)!==walletOnly)return deny();
  // Both independent read checks follow the consumed, authorized wallet proof.
  const [account,enrolled]=await Promise.all([
   admin.auth.admin.getUserById(c.actor),
   walletOnly?Promise.resolve(null):admin.auth.admin.mfa.listFactors({userId:c.actor}),
  ]);
  const user=account.data.user;
  if(account.error||!user||user.id!==c.actor||user.is_anonymous!==false||!user.email||!user.email_confirmed_at||(!walletOnly&&(!enrolled||enrolled.error)))return deny();
  const enrolledTotp=enrolled?.data?.factors.filter(f=>f.factor_type==="totp"&&f.status==="verified")??[];
  if(!walletOnly&&!enrolledTotp.length)return deny();
  const link=await admin.auth.admin.generateLink({type:"magiclink",email:user.email});
  if(link.error||link.data.user?.id!==c.actor||!link.data.properties?.hashed_token)return deny();
  authClient=createClient(url,anon,options);
  const login=await authClient.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:"email"});
  authenticated=!!login.data.session;
  if(login.error||login.data.user?.id!==c.actor||!authenticated)return deny();
  // Native challenge/verify checks factor ownership in the newly issued session.
  // Reuse a single already verified factor; retain the existing selection path
  // for accounts with multiple verified factors.
  if(!walletOnly){
  let factorId=enrolledTotp.length===1?enrolledTotp[0].id:undefined;
  if(!factorId){
   const factors=await authClient.auth.mfa.listFactors();
   if(factors.error)return deny();
   factorId=factors.data.totp.find(f=>f.status==="verified")?.id;
  }
  if(!factorId)return deny();
  const mfa=await authClient.auth.mfa.challengeAndVerify({factorId,code:body.code});
  if(mfa.error){
   // This fixed error is returned only after proof and active member validation.
   // Never expose account, factor, raw provider error, signature or TOTP data.
   if(mfa.error.code==="mfa_verification_failed")return jsonResponse({success:false,error:"MFA_CODE_REJECTED"},422,origin);
   return deny();
  }
  }
  const assurance=await authClient.auth.mfa.getAuthenticatorAssuranceLevel();
  const current=await authClient.auth.getSession();
  const session=current.data.session;
  if(assurance.error||assurance.data.currentLevel!==(walletOnly?"aal1":"aal2")||current.error||!session||session.user.id!==c.actor)return deny();
  // Bind with the actual new AAL2 bearer; the database rechecks live session,
  // active member revision and the short-lived consumed proof ticket.
  const bound=await fetch(url+"/rest/v1/rpc/"+(walletOnly?"v4_ops_wallet_only_bind":"v4_ops_wallet_login_bind"),{
   method:"POST",redirect:"error",
   headers:{apikey:anon,authorization:"Bearer "+session.access_token,"content-type":"application/json"},
   body:JSON.stringify({p_ticket:c.ticket}),signal:AbortSignal.timeout(15000),
  });
  if(!bound.ok||await bound.json()!==true)return deny();
  deliver=true;
  return jsonResponse({success:true,address:verified.address,wallet_only:walletOnly,access_token:session.access_token,refresh_token:session.refresh_token},200,origin);
 }catch{return deny();}
 finally{if(authClient&&authenticated&&!deliver){try{await authClient.auth.signOut({scope:"local"})}catch{/* no session delivered */}}}
});
