// S09 mainnet settlement: privileged endpoint, never browser-facing.
// Each request must bind to an independently authenticated on-chain order.
// Fail-closed by default. One durable DB lock is written before ANY wallet send.
// Authentication alone never grants arbitrary V5 wallet signing.
import { Address, Cell, Dictionary, TupleBuilder, SendMode, internal } from "npm:@ton/core@0.63.1";
import { TonClient, WalletContractV5R1 } from "npm:@ton/ton@16.3.0";
import { keyPairFromSeed, mnemonicToPrivateKey, signVerify } from "npm:@ton/crypto@3.3.0";
import { mnemonicToSeed, validateMnemonic } from "npm:@scure/bip39@2.4.0";
import { wordlist as english } from "npm:@scure/bip39@2.4.0/wordlists/english.js";
import { createHmac } from "node:crypto";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { Buffer } from "node:buffer";

const MARKETPLACE = Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg").toRawString();
const VERIFIER = Address.parse("EQDIO-y0M_WIC8khSjazG_6-F3nl8frIdSyduzcZtXk6R3Eh");
const OWNER = "0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503";
const RAW = /^0:[0-9a-f]{64}$/;
const HEX = /^[0-9a-f]{64}$/;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
const BOC_MAX = 32768;
const ORDER = /^[1-9][0-9]{0,19}$/;
const UINT64_MAX = 0xffff_ffff_ffff_ffffn;
const EXACT_KEYS = [
  "authorized_sender","marketplace","network_global_id","order_id",
  "settlement_body_boc","signature_bundle_boc","statement_boc","statement_hash","vault"
].sort().join(",");

class Rejected extends Error {
  constructor(readonly status: number, reason: string) { super(reason); }
}
const deny = (code: number, reason: string): never => { throw new Rejected(code, reason); };
const json = (value: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(value), {
    status, headers: {"content-type":"application/json","cache-control":"no-store"}
  });
function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a), right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let differences = 0;
  for (let i = 0; i < left.length; i++) differences |= left[i] ^ right[i];
  return differences === 0;
}
function oneCell(boc: unknown, kind: string): Cell {
  if (typeof boc !== "string" || boc.length < 8 || boc.length > BOC_MAX || !B64.test(boc))
    deny(422, "Invalid " + kind + " BOC");
  const cells = Cell.fromBoc(Buffer.from(boc as string, "base64"));
  if (cells.length !== 1) deny(422, "Noncanonical " + kind + " BOC");
  return cells[0];
}
function getStatement(statement: Cell, now: number, market: string) {
  const root = statement.beginParse();
  if (root.loadUint(32) !== 0x56523301 ||
      root.loadUint(16) !== 2 ||
      root.loadInt(32) !== -239) deny(422, "Invalid statement domain");
  const identity = root.loadRef().beginParse();
  const operation = root.loadRef().beginParse();
  const dispatch = root.loadRef().beginParse();
  const result = root.loadRef().beginParse();
  root.endParse();
  const marketplace = identity.loadAddress()?.toRawString();
  const vault = identity.loadAddress()?.toRawString();
  const buyer = identity.loadAddress();
  const orderId = identity.loadUintBig(64);
  const principal = identity.loadCoins();
  identity.endParse();
  const operationId = operation.loadUintBig(64);
  const queryId = operation.loadUintBig(64);
  operation.endParse();
  const txHash = dispatch.loadUintBig(256);
  const msgHash = dispatch.loadUintBig(256);
  const templateHash = dispatch.loadUintBig(256);
  dispatch.endParse();
  const outcome = result.loadUint(8);
  const receiptTxHash = result.loadUintBig(256);
  const receiptMsgHash = result.loadUintBig(256);
  const settledAmount = result.loadCoins();
  const mcSeqno = result.loadUint(32);
  const expiresAt = result.loadUintBig(64);
  const epoch = result.loadUint(32);
  result.endParse();
  if(marketplace !== market || !vault || !buyer ||
     orderId < 1n || orderId > UINT64_MAX || principal !== 200000000n ||
     !operationId || !queryId || !txHash || !msgHash || !templateHash ||
     !receiptTxHash || !receiptMsgHash ||
     outcome !== 1 || settledAmount !== principal || !mcSeqno || !epoch ||
     expiresAt <= BigInt(now + 30) || expiresAt > BigInt(now + 900))
    deny(422, "S09 statement identity or expiry mismatch");
  return { vault,orderId:orderId.toString(),principal,operationId,queryId,templateHash,epoch };
}
function parseRequest(value: unknown, now: number, market: string) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    deny(422, "Invalid settlement request");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).sort().join(",") !== EXACT_KEYS ||
      input.network_global_id !== -239 || typeof input.order_id !== "string" ||
      !ORDER.test(input.order_id) || BigInt(input.order_id) > UINT64_MAX ||
      input.marketplace !== market || input.authorized_sender !== OWNER ||
      typeof input.vault !== "string" || !RAW.test(input.vault) ||
      typeof input.statement_hash !== "string" || !HEX.test(input.statement_hash))
    deny(422, "Unpinned S09 Mainnet settlement request");
  const statement = oneCell(input.statement_boc, "statement");
  const bundle = oneCell(input.signature_bundle_boc, "signature bundle");
  const body = oneCell(input.settlement_body_boc, "settlement body");
  const slice = body.beginParse();
  if (slice.loadUint(32) !== 0x72730503) deny(422, "Unexpected Vault opcode");
  const statementFromBody = slice.loadRef();
  const bundleFromBody = slice.loadRef();
  slice.endParse();
  if (!statementFromBody.equals(statement) || !bundleFromBody.equals(bundle) ||
      statement.hash().toString("hex") !== input.statement_hash)
    deny(422, "S09 attestation BOC mismatch");
  const decoded = getStatement(statement, now, market);
  if (decoded.vault !== input.vault || decoded.orderId !== input.order_id)
    deny(422, "Statement order or Vault mismatch");
  return {
    statement,bundle,body,decoded,
    vault: input.vault as string,
    orderId: decoded.orderId,
    statementHash: input.statement_hash as string
  };
}
async function method(client: TonClient, address: Address, name: string, number?: bigint) {
  const args = new TupleBuilder();
  if (number !== undefined) args.writeNumber(number);
  return (await client.runMethod(address,name,args.build())).stack;
}
async function requireBoundVault(client: TonClient, request: ReturnType<typeof parseRequest>, market: string, verifier: Address) {
  const vault = Address.parseRaw(request.vault);
  const bound = (await method(client, Address.parseRaw(market), "marketplaceReserveVaultV3", BigInt(request.orderId))).readAddressOpt();
  if (!bound || bound.toRawString() !== request.vault)
    deny(409,"Vault is not bound to the requested Mainnet order");
  const status = (await method(client,vault,"reserveVaultStatusV3")).readBigNumber();
  const principal = (await method(client,vault,"reserveVaultPrincipalV3")).readBigNumber();
  const inFlight = (await method(client,vault,"reserveVaultInFlightV3")).readBigNumber();
  const operation = (await method(client,vault,"reserveVaultOperationV3")).readBigNumber();
  const query = (await method(client,vault,"reserveVaultQueryV3")).readBigNumber();
  const template = (await method(client,vault,"reserveVaultDispatchMessageHashV3")).readBigNumber();
  if(status !== 2n || principal !== 200000000n || inFlight !== principal ||
     operation !== request.decoded.operationId ||
     query !== request.decoded.queryId ||
     template !== request.decoded.templateHash)
    deny(409,"Vault state does not authorize attestation");
  const verifierNetwork = (await method(client,verifier,"verifierNetwork")).readBigNumber();
  const verifierEpoch = (await method(client,verifier,"verifierEpoch")).readBigNumber();
  const verifierThreshold = (await method(client,verifier,"verifierThreshold")).readBigNumber();
  const verifierMarketplace = (await method(client,verifier,"verifierMarketplace")).readAddress();
  if(verifierNetwork !== -239n || verifierEpoch !== BigInt(request.decoded.epoch) ||
     verifierThreshold !== 3n || verifierMarketplace.toRawString() !== market)
    deny(409,"On-chain verifier policy mismatch");
  const signatures = request.bundle.beginParse().loadDict(
    Dictionary.Keys.Uint(8),Dictionary.Values.Cell()
  );
  if(signatures.keys().length !== 3 ||
     ![0,1,2].every(index=>signatures.has(index)))
    deny(422,"Exactly three validator signatures required");
  const digest = request.statement.hash();
  for(let index=0;index<3;index++){
    const key = (await method(client,verifier,"verifierValidatorKey",BigInt(index))).readBigNumber();
    if(key<=0n || key>=(1n<<256n))deny(409,"Verifier validator key invalid");
    const signatureCell = signatures.get(index)!;
    const signatureSlice = signatureCell.beginParse();
    if(signatureSlice.remainingBits!==512 || signatureSlice.remainingRefs!==0)
      deny(422,"Validator signature cell invalid");
    const signature = signatureSlice.loadBuffer(64);
    signatureSlice.endParse();
    const publicKey = Buffer.from(key.toString(16).padStart(64,"0"),"hex");
    if(!signVerify(digest,signature,publicKey))
      deny(422,"Invalid 3/3 settlement validator signature");
  }
}
// BIP39 / SLIP-0010 Ed25519 hardened path m/44'/607'/0'.
// Never accept a key from its format alone: enforce the pinned owner wallet address.
async function deriveOwnerKey(phrase: string, scheme: string | undefined) {
  const words = phrase.trim().normalize("NFKD").split(/\s+/);
  if (words.length !== 12 && words.length !== 24)
    deny(503, "Settlement wallet mnemonic format unsupported");
  const selected = scheme || (words.length === 12 ? "bip39" : "ton");
  if (selected !== "ton" && selected !== "bip39")
    deny(503, "Unsupported settlement wallet mnemonic scheme");
  if (selected === "ton") {
    if (words.length !== 24) deny(503, "TON mnemonic requires 24 words");
    return await mnemonicToPrivateKey(words);
  }
  const phraseNfkd = words.join(" ");
  if (!validateMnemonic(phraseNfkd, english))
    deny(503, "Invalid BIP39 mnemonic checksum");
  const seed = Buffer.from(await mnemonicToSeed(phraseNfkd));
  let digest = createHmac("sha512", "ed25519 seed").update(seed).digest();
  seed.fill(0);
  for (const index of [44, 607, 0]) {
    const hardened = Buffer.alloc(4);
    hardened.writeUInt32BE((index + 0x80000000) >>> 0);
    digest = createHmac("sha512", digest.subarray(32))
      .update(Buffer.concat([Buffer.alloc(1), digest.subarray(0, 32), hardened]))
      .digest();
  }
  const secretSeed = Buffer.from(digest.subarray(0, 32));
  digest.fill(0);
  const key = keyPairFromSeed(secretSeed);
  secretSeed.fill(0);
  return key;
}

// Never infer wallet availability from process-local memory: each Edge
// Function invocation can run on a different isolate or machine.
type WalletSlot = { marketplace_raw:string;order_id:string;statement_hash:string;vault_raw:string;wallet_seqno:number };
async function readWalletSlot(admin:ReturnType<typeof serviceClient>):Promise<WalletSlot|null> {
 const {data,error}=await admin.from("mainnet_s09_wallet_submission_gate")
  .select("marketplace_raw,order_id,statement_hash,vault_raw,wallet_seqno")
  .eq("wallet_raw",OWNER).maybeSingle();
 if(error)deny(503,"S09 wallet submission gate unavailable");
 if(data===null)return null;
 // The service-role client has no generated schema types. Validate returned
 // JSON structurally instead of trusting the remote row or a TS assertion.
 const unknownRow:unknown=data;
 if(!unknownRow||typeof unknownRow!=="object"||Array.isArray(unknownRow))
  deny(503,"Invalid S09 wallet gate state");
 const row=unknownRow as Record<string,unknown>;
 if(typeof row.marketplace_raw!=="string"||!RAW.test(row.marketplace_raw)||typeof row.order_id!=="string"||
    typeof row.statement_hash!=="string"||!HEX.test(row.statement_hash)||
    typeof row.vault_raw!=="string"||!RAW.test(row.vault_raw)||
    typeof row.wallet_seqno!=="number"||!Number.isSafeInteger(row.wallet_seqno)||
    row.wallet_seqno<0)
  deny(503,"Invalid S09 wallet gate state");
 return row as WalletSlot;
}
async function walletSeqno(client:TonClient):Promise<number>{
 const seqno=(await method(client,Address.parseRaw(OWNER),"seqno")).readNumber();
 if(!Number.isSafeInteger(seqno)||seqno<0||seqno>4294967295)
  deny(503,"Unverifiable settlement wallet seqno");
 return seqno;
}
// Only chain-observed PAID state on the exact previous order Vault and
// exactly one wallet seqno increment can advance the wallet lane.
// RPC failures / pending / bounced / ambiguous transfers remain blocked.
async function previousWalletTransferConfirmed(
 client:TonClient,slot:WalletSlot|null,currentSeqno:number
):Promise<boolean>{
 if(slot===null)return true;
 if(!ORDER.test(slot.order_id)||BigInt(slot.order_id)>UINT64_MAX||
    currentSeqno!==slot.wallet_seqno+1)return false;
 try{
  const bound=(await method(client,Address.parseRaw(slot.marketplace_raw),
   "marketplaceReserveVaultV3",BigInt(slot.order_id))).readAddressOpt();
  if(!bound||bound.toRawString()!==slot.vault_raw)return false;
  const vault=Address.parseRaw(slot.vault_raw);
  const status=(await method(client,vault,"reserveVaultStatusV3")).readBigNumber();
  const paid=(await method(client,vault,"reserveVaultPaidV3")).readBigNumber();
  const inFlight=(await method(client,vault,"reserveVaultInFlightV3")).readBigNumber();
  return status===3n&&paid===200000000n&&inFlight===0n;
 }catch{return false;}
}
function mainnetClient():TonClient{
 const apiKey=Deno.env.get("TONCENTER_MAINNET_API_KEY");
 if(!apiKey)deny(503,"Mainnet RPC not configured");
 return new TonClient({
  endpoint:"https://toncenter.com/api/v2/jsonRPC",apiKey
 });
}
function serviceClient(){
 const dbUrl=Deno.env.get("SUPABASE_URL");
 let dbKey:string|undefined;
 try {
  const url=new URL(dbUrl??"");
  if(url.origin!=="https://qmvvlkierfiogituccbo.supabase.co"||
     url.pathname!=="/"||url.username||url.password||url.search||url.hash)
   throw Error("Unexpected database origin");
  const keys=Deno.env.get("SUPABASE_SECRET_KEYS");
  if(keys){
   const parsed=JSON.parse(keys);
   if(typeof parsed?.default==="string")dbKey=parsed.default;
  }
  dbKey??=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!dbKey||dbKey.length<20||dbKey.length>512||/\s/.test(dbKey))
   throw Error("Invalid database credential");
 }catch{
  throw new Rejected(503,"S09 wallet submission database unavailable");
 }
 // Deno's type checker does not narrow a URL validated inside try/catch.
 if(typeof dbUrl!=="string"||typeof dbKey!=="string")
  throw new Rejected(503,"S09 wallet submission database unavailable");
 return createClient(dbUrl,dbKey,{auth:{persistSession:false}});
}

async function execute(request: Request) {
  if (request.method !== "POST") deny(405, "POST only");
  if(request.headers.has("origin"))deny(403,"Server-only settlement");
  const v4=request.headers.get("x-marketplace-version")==="v4";
  if(request.headers.has("x-marketplace-version")&&!v4)deny(422,"Unknown settlement version");
  const token = Deno.env.get(v4?"V4_MAINNET_SETTLEMENT_OPERATOR_TOKEN":"V3_MAINNET_SETTLEMENT_OPERATOR_TOKEN");
  if(v4&&token===Deno.env.get("V3_MAINNET_SETTLEMENT_OPERATOR_TOKEN"))deny(503,"Distinct V4 settlement token required");
  if(!token || token.length<32 || token.length>256 ||
     !constantTimeEqual(request.headers.get("authorization") || "", "Bearer " + token))
    deny(401,"Unauthorized settlement operator");
  const payload = await request.text();
  if(payload.length > 65536)deny(413,"Settlement request too large");
  const input=JSON.parse(payload);
  const market=v4?Address.parse(Deno.env.get("V4_MAINNET_MARKETPLACE_ADDRESS")??"").toRawString():MARKETPLACE;
  const verifier=v4?Address.parse(Deno.env.get("V4_MAINNET_VERIFIER_ADDRESS")??""):VERIFIER;
  const codeHash=v4?Deno.env.get("V4_MAINNET_MARKETPLACE_CODE_HASH"):null;
  if(v4&&(!RAW.test(market)||market===MARKETPLACE||market==="0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f"||verifier.workChain!==0||verifier.equals(VERIFIER)||!HEX.test(codeHash??"")))deny(503,"V4 settlement deployment not pinned");
  if(v4&&(Deno.env.get("V4_SETTLEMENT_RELEASE_APPROVED")!=="true"||Deno.env.get("V4_REMOTE_BROADCAST_APPROVED")!=="true"))deny(503,"V4 settlement not released");
  // Authenticated, no-wallet-key readiness probe. The VPS checks this
  // before it writes the local irreversible per-order .submitting marker.
  if(input && typeof input==="object" && !Array.isArray(input) &&
     Object.keys(input).length===1 && input.wallet_gate_probe===true){
    const client=mainnetClient();
    const admin=serviceClient();
    const slot=await readWalletSlot(admin);
    const seqno=await walletSeqno(client);
    return json({wallet_available:await previousWalletTransferConfirmed(client,slot,seqno),
      transaction_submitted:false,...(v4?{chain_version:"v4",marketplace:market}:{})});
  }
  // A fresh deployment or stored mnemonic NEVER grants signing permission.
  if(!v4&&(Deno.env.get("V3_MAINNET_S09_RELIST_RELEASE_READY") !== "true" ||
      Deno.env.get("V3_MAINNET_S09_REMOTE_BROADCAST_ENABLED") !== "true"))
    deny(503,"Mainnet settlement service not released");
  const approved = parseRequest(input,Math.floor(Date.now()/1000),market);
  // Scoped acceptance authorizes only order 1; later orders require
  // both explicit full-production approvals in addition to remote release.
  if(!v4 && approved.orderId === "1") {
    if(Deno.env.get("V3_MAINNET_S09_SINGLE_ORDER_SETTLEMENT_READY") !== "true" &&
       !(Deno.env.get("V3_MAINNET_S09_ACCEPTANCE_PASSED") === "true" &&
         Deno.env.get("V3_MAINNET_RELEASE_APPROVED") === "true"))
      deny(503,"Mainnet settlement service not released");
  } else if(!v4&&(Deno.env.get("V3_MAINNET_S09_ACCEPTANCE_PASSED") !== "true" ||
            Deno.env.get("V3_MAINNET_RELEASE_APPROVED") !== "true"))
    deny(503,"Mainnet multi-order settlement not released");
  const client=mainnetClient();
  if(v4){
    const state=await client.getContractState(Address.parseRaw(market));
    const cells=state.code?Cell.fromBoc(state.code):[];
    if(state.state!=="active"||cells.length!==1||cells[0].hash().toString("hex")!==codeHash||
       (await method(client,Address.parseRaw(market),"listingLifecycleVersionV4")).readBigNumber()!==4n)deny(409,"V4 Marketplace code mismatch");
  }
  await requireBoundVault(client,approved,market,verifier);
  const mnemonic = Deno.env.get("V3_MAINNET_WALLET_MNEMONIC");
  if(!mnemonic)throw new Rejected(503,"Settlement wallet not configured");
  const key=await deriveOwnerKey(
    mnemonic,Deno.env.get("V3_MAINNET_WALLET_MNEMONIC_SCHEME")
  );
  const wallet=WalletContractV5R1.create({workchain:0,publicKey:key.publicKey});
  if(wallet.address.toRawString()!==OWNER)
    deny(503,"Settlement wallet address differs from authorized Mainnet owner");
  const admin=serviceClient();
  const signer=client.open(wallet);
  const seqno=await signer.getSeqno();
  if(!Number.isSafeInteger(seqno)||seqno<0||seqno>4294967295)
    deny(503,"Unverifiable settlement wallet seqno");
  const previous=await readWalletSlot(admin);
  if((previous?.marketplace_raw===market&&previous?.order_id===approved.orderId)||
     !await previousWalletTransferConfirmed(client,previous,seqno))
    deny(409,"S09 settlement wallet busy or prior transfer unconfirmed");
  // The wallet lane AND immutable per-order attempt are claimed in one
  // Postgres transaction under a global advisory lock. If a competing Edge
  // instance wins, the loser must not sign or retry automatically.
  const {data:claimed,error:claimError}=await admin
    .rpc("mainnet_v4_claim_shared_wallet_submission",{
      p_wallet_raw:OWNER,p_marketplace_raw:market,p_order_id:approved.orderId,
      p_statement_hash:approved.statementHash,p_vault_raw:approved.vault,
      p_wallet_seqno:seqno,
      p_previous_marketplace_raw:previous?.marketplace_raw??null,
      p_previous_order_id:previous?.order_id??null,
      p_previous_statement_hash:previous?.statement_hash??null
    });
  if(claimError||claimed!==true)
    deny(409,"S09 wallet or order already claimed; no wallet send");
  // Any RPC error, timeout or crash after the claim remains permanently
  // uncertain. The next order can proceed only after prior Vault PAID
  // and exactly one V5R1 seqno increment are observed on-chain.
  await signer.sendTransfer({
    seqno,secretKey:key.secretKey,
    sendMode:SendMode.PAY_GAS_SEPARATELY,
    messages:[internal({
      to:Address.parseRaw(approved.vault),
      value:120000000n,
      bounce:true,
      body:approved.body
    })]
  });
  return json({
    submission_accepted:true,network_global_id:-239,
    order_id:approved.orderId,statement_hash:approved.statementHash,
    vault:approved.vault,masterchain_finalized:false,...(v4?{chain_version:"v4",marketplace:market}:{})
  });
}
Deno.serve(async request=>{
  try { return await execute(request); }
  catch(error){
    // Do not expose the wallet, mnemonic, operator secret, BOC or chain API response.
    const code=error instanceof Rejected ? error.status : 503;
    const message=error instanceof Rejected ? error.message : "Settlement request not confirmed";
    return json({success:false,error:message},code);
  }
});
