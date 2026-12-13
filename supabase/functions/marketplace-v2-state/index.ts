import {cachedV4Rate,rateDb} from "../_shared/v4-cached-rate.ts";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {v4AdminChange,unregisteredReturnEligible,parseV4AdminRate,v4AdminRateWindow} from "../_shared/v4-admin-chain-policy.ts";
import {v4ControlAllows} from "../_shared/v4-admin-control.ts";
import { parseUnifiedSaleTerms, quoteAnchorNano, assertUnifiedOriginalReceipt, newListingPricePolicy } from "../_shared/marketplace-v4-sale-terms.ts";
import { Address, beginCell, Cell, Dictionary, toNano } from "npm:@ton/core";
import { Buffer } from "node:buffer";
import { handleCors, jsonResponse } from "./http.ts";
import { matchV4ListingReceipt } from "../_shared/marketplace-v4-listing-receipt.ts";
import { getV4MainnetBinding, v4MainnetReleaseReady, type V4MainnetBinding } from "../_shared/marketplace-v4-release.ts";

const TONCENTER_RUN_GET_URL = "https://toncenter.com/api/v2/runGetMethod";
const UINT64_MAX = (1n << 64n) - 1n;
// Testnet observation only. There is no V4 Mainnet release address yet.
const V4_TESTNET_MARKETPLACE = Address.parse("kQAGjU9Ph1ab1YRNRmu-ZTCIX40n_YPe8usswef6mhzFce55");
const V4_TESTNET_ESCROW = Address.parse("kQAwqV4Sz2aQDF7hReUqZLDdkYxvgfQTqJRE-90N2cWEdMy6");
function getterRpc(network: "mainnet" | "testnet") {
  return network === "testnet"
    ? { url: "https://testnet.toncenter.com/api/v2/runGetMethod", apiKey: Deno.env.get("TONCENTER_TESTNET_API_KEY") }
    : { url: TONCENTER_RUN_GET_URL, apiKey: Deno.env.get("TONCENTER_MAINNET_API_KEY") ?? Deno.env.get("TONCENTER_API_KEY") };
}
const V3_MAINNET_MARKETPLACE = Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg");
const V3_MAINNET_ESCROW = Address.parse("EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC");

type ToncenterRunGetResponse = {
  ok?: boolean;
  error?: string;
  stack?: unknown[];
  result?: {
    stack?: unknown[];
  };
};

function parseNumericStackValue(entry: unknown): bigint {
  let raw: unknown;

  if (Array.isArray(entry) && entry.length >= 2 && entry[0] === "num") {
    raw = entry[1];
  } else if (
    entry !== null &&
    typeof entry === "object" &&
    "type" in entry &&
    entry.type === "num" &&
    "value" in entry
  ) {
    raw = entry.value;
  }

  if (typeof raw !== "string") {
    throw new Error("TONCENTER returned an unexpected getter stack value");
  }

  try {
    // TON Center encodes TVM true (-1) as signed hexadecimal "-0x1".
    // JavaScript BigInt does not accept a sign before a hexadecimal prefix.
    if (/^-0x[0-9a-f]+$/i.test(raw)) return -BigInt(raw.slice(1));
    if (!/^(?:-?[0-9]+|0x[0-9a-f]+)$/i.test(raw)) throw new Error("Invalid integer");
    return BigInt(raw);
  } catch {
    throw new Error("TONCENTER returned an invalid numeric getter value");
  }
}

// TON Center v2 may return a Tolk struct as seven separate TVM stack
// entries, or as a tuple. Older contracts/getters can return one serialized
// Cell. Decode only those exact shapes and reserialize the struct so the
// existing full escrow record parser and identity checks remain unchanged.
function stackItemTag(entry: unknown): string | null {
  if (Array.isArray(entry) && typeof entry[0] === "string") return entry[0];
  if (entry !== null && typeof entry === "object" && "type" in entry &&
      typeof entry.type === "string") return entry.type;
  return null;
}

function stackItemValue(entry: unknown): unknown {
  if (Array.isArray(entry)) return entry[1];
  if (entry !== null && typeof entry === "object" && "value" in entry) return entry.value;
  return undefined;
}

function cellFromStackEntry(entry: unknown, expectedTag: "cell" | "slice"): Cell {
  const tag = stackItemTag(entry);
  if (!tag || !([expectedTag, `tvm.${expectedTag}`].includes(tag.toLowerCase()) || (expectedTag === "slice" && ["cell", "tvm.cell"].includes(tag.toLowerCase())))) {
    throw new Error(`TONCENTER escrow record expected ${expectedTag} stack item`);
  }
  const value = stackItemValue(entry);
  const bytes = typeof value === "string"
    ? value
    : value && typeof value === "object" && "bytes" in value &&
        typeof value.bytes === "string"
    ? value.bytes
    : undefined;
  if (typeof bytes !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes)) {
    throw new Error("TONCENTER returned an invalid escrow record BoC");
  }
  const roots = Cell.fromBoc(Buffer.from(bytes, "base64"));
  if (roots.length !== 1) throw new Error("TONCENTER returned an invalid escrow record BoC");
  return roots[0];
}

function escrowRecordFromGetterStack(values: unknown[]): Cell {
  if (values.length === 1 && (stackItemTag(values[0]) === "cell" ||
      stackItemTag(values[0])?.toLowerCase() === "tvm.cell")) {
    return cellFromStackEntry(values[0], "cell");
  }

  let fields: unknown[] = values;
  if (values.length === 1 &&
      (stackItemTag(values[0]) === "tuple" || stackItemTag(values[0]) === "tvm.Tuple")) {
    const value = stackItemValue(values[0]);
    fields = Array.isArray(value) ? value :
      value !== null && typeof value === "object" && "elements" in value &&
      Array.isArray(value.elements) ? value.elements : [];
  }
  // NFTEscrowV2Record: escrowId, nftItem, seller, productId, status,
  // queryId, extra: Cell<NFTEscrowV2RecordExtra>. Nothing may be omitted.
  if (fields.length === 8) {
    if (parseNumericStackValue(fields[7]) !== 0x85n) {
      throw new Error("TONCENTER escrow record invalid optional struct marker");
    }
    fields = fields.slice(0, 7);
  }
  if (fields.length !== 7) {
    throw new Error("TONCENTER escrow record getter has an invalid struct shape");
  }
  const asUnsigned = (entry: unknown, bits: number): bigint => {
    const value = parseNumericStackValue(entry);
    if (value < 0n || value >= (1n << BigInt(bits))) {
      throw new Error("TONCENTER escrow record integer is out of range");
    }
    return value;
  };
  const asAddress = (entry: unknown): Address => {
    const slice = cellFromStackEntry(entry, "slice").beginParse();
    const address = slice.loadAddress();
    slice.endParse();
    if (!address) throw new Error("TONCENTER escrow record contains a null address");
    return address;
  };
  const escrowId = asUnsigned(fields[0], 64);
  const nftItem = asAddress(fields[1]);
  const seller = asAddress(fields[2]);
  const productId = asUnsigned(fields[3], 64);
  const status = asUnsigned(fields[4], 8);
  const queryId = asUnsigned(fields[5], 64);
  const extra = cellFromStackEntry(fields[6], "cell");
  return beginCell()
    .storeUint(escrowId, 64)
    .storeAddress(nftItem)
    .storeAddress(seller)
    .storeUint(productId, 64)
    .storeUint(status, 8)
    .storeUint(queryId, 64)
    .storeRef(extra)
    .endCell();
}

function productRecordFromGetterStack(values: unknown[]): Cell {
  if (values.length === 1 && stackItemTag(values[0])?.toLowerCase().replace("tvm.", "") === "cell") return cellFromStackEntry(values[0], "cell");
  let fields = values;
  if (values.length === 1 && ["tuple", "tvm.Tuple"].includes(stackItemTag(values[0]) ?? "")) {
    const v = stackItemValue(values[0]);
    fields = Array.isArray(v) ? v : v && typeof v === "object" && "elements" in v && Array.isArray(v.elements) ? v.elements : [];
  }
  if (fields.length === 11) {
    if (parseNumericStackValue(fields[10]) !== 0x87n) throw new Error("Invalid product struct marker");
    fields = fields.slice(0, 10);
  }
  if (fields.length !== 10) throw new Error("Invalid product struct shape");
  const n = (i: number, bits: number) => { const v = parseNumericStackValue(fields[i]); if (v < 0n || v >= (1n << BigInt(bits))) throw new Error("Invalid product integer"); return v; };
  const a = (i: number) => { const s = cellFromStackEntry(fields[i], "slice").beginParse(); const v = s.loadAddress(); s.endParse(); return v; };
  return beginCell().storeUint(n(0,64),64).storeAddress(a(1)).storeAddress(a(2)).storeCoins(n(3,120)).storeUint(n(4,64),64).storeUint(n(5,64),64).storeUint(n(6,64),64).storeUint(n(7,8),8).storeUint(n(8,32),32).storeRef(cellFromStackEntry(fields[9],"cell")).endCell();
}

function parseMarketplaceProduct(cell: Cell) {
  const slice = cell.beginParse();
  const id = slice.loadUintBig(64);
  const seller = slice.loadAddress();
  const nftItem = slice.loadAddress();
  const price = slice.loadCoins();
  const escrowId = slice.loadUintBig(64);
  const queryId = slice.loadUintBig(64);
  slice.loadUintBig(64); // refundQueryId
  const status = slice.loadUint(8);
  const createdAt = slice.loadUint(32);
  const extra = slice.loadRef().beginParse();
  const collection = extra.loadAddress();
  const itemIndex = extra.loadUintBig(256);
  const kind = extra.loadUint(8);
  extra.endParse();
  slice.endParse();

  if (!seller || !nftItem || !collection) {
    throw new Error("Marketplace product record contains an invalid address");
  }
  return {
    id,
    seller: seller.toRawString(),
    nftItem: nftItem.toRawString(),
    price,
    escrowId,
    queryId,
    status,
    createdAt,
    collection: collection.toRawString(),
    itemIndex,
    kind,
  };
}


async function runGetMethodCell(
  address: string,
  method: string,
  stack: unknown[] = [],
  network: "mainnet" | "testnet" = "mainnet",
): Promise<Cell> {
  const { url, apiKey } = getterRpc(network);
  if (!apiKey) throw new Error("TONCENTER server configuration unavailable");

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    body: JSON.stringify({ address, method, stack }),
  });
  if (!response.ok) throw new Error(`TONCENTER getter request failed (${response.status})`);

  const result = await response.json() as ToncenterRunGetResponse & {
    result?: { stack?: unknown[]; exit_code?: number };
  };
  if (result.ok !== true || (result.result?.exit_code !== undefined &&
      result.result.exit_code !== 0)) {
    throw new Error("TONCENTER getter execution failed");
  }
  const values = Array.isArray(result.result?.stack) ? result.result.stack : result.stack;
  if (!Array.isArray(values)) {
    throw new Error("S09 v21: TONCENTER escrow getter missing stack array");
  }
  if(method==="originalListingExtraCellV4"){if(values.length!==1||result.result?.exit_code!==0)throw Error("Invalid original receipt getter");return cellFromStackEntry(values[0],"cell");}
  return method === "productV2" ? productRecordFromGetterStack(values) : escrowRecordFromGetterStack(values);
}

type EscrowRecordSnapshot = {
  escrowId: bigint;
  nftItem: string;
  seller: string;
  productId: bigint;
  status: number;
  queryId: bigint;
  collection: string;
  itemIndex: bigint;
  kind: number;
};

function parseEscrowRecord(cell: Cell): EscrowRecordSnapshot {
  const slice = cell.beginParse();
  const escrowId = slice.loadUintBig(64);
  const nftItem = slice.loadAddress();
  const seller = slice.loadAddress();
  const productId = slice.loadUintBig(64);
  const status = slice.loadUint(8);
  const queryId = slice.loadUintBig(64);
  const extra = slice.loadRef().beginParse();
  const collection = extra.loadAddress();
  const itemIndex = extra.loadUintBig(256);
  const kind = extra.loadUint(8);
  extra.endParse();
  slice.endParse();

  if (!nftItem || !seller || !collection) {
    throw new Error("Escrow record contains an invalid address");
  }
  return {
    escrowId,
    nftItem: nftItem.toRawString(),
    seller: seller.toRawString(),
    productId,
    status,
    queryId,
    collection: collection.toRawString(),
    itemIndex,
    kind,
  };
}

async function runGetMethod(
  address: string,
  method: string,
  stack: unknown[] = [],
  optionalAssetId = false,
  network: "mainnet" | "testnet" = "mainnet",
): Promise<bigint> {
  const { url, apiKey } = getterRpc(network);
  if (!apiKey) {
    throw new Error("TONCENTER server configuration unavailable");
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    body: JSON.stringify({ address, method, stack }),
  });

  if (!response.ok) {
    throw new Error(`TONCENTER getter request failed (${response.status})`);
  }

  const result = await response.json() as ToncenterRunGetResponse;
  if (result.ok !== true) {
    throw new Error(
      typeof result.error === "string"
        ? result.error
        : "TONCENTER getter execution failed",
    );
  }

  const values = result.stack ?? result.result?.stack;
  if (!Array.isArray(values) || values.length !== 1) {
    throw new Error("TONCENTER getter returned an unexpected stack");
  }

  if (optionalAssetId) {
    const tag=stackItemTag(values[0])?.toLowerCase().replace("tvm.", "");
    const value=stackItemValue(values[0]);
    const exit=(result.result as {exit_code?:number}|undefined)?.exit_code ?? (result as {exit_code?:number}).exit_code;
    if(exit!==0)throw Error("Optional asset getter did not exit successfully");
    if(tag==="null"&&value===null)return -1n;
    if(tag==="list"&&value!==null&&typeof value==="object"&&"elements" in value&&Array.isArray(value.elements)&&value.elements.length===0)return -1n;
    const id=parseNumericStackValue(values[0]);
    if(id<=0n||id>UINT64_MAX)throw Error("Invalid optional asset ID");
    return id;
  }
  return parseNumericStackValue(values[0]);
}

// Allow this user-authorized S09 Mainnet acceptance listing without opening
// the general listing switch to other sellers or collectibles. The seller
// must still pass TON Proof and sign the on-chain listing and NFT transfer.
const S09_ACCEPTANCE_NFT = Address.parse("EQCaAbklhCSAAAMakcXY6mBjKLClnb_kw98waK8YgGYnvp76");
const S09_ACCEPTANCE_SELLER = Address.parse("UQDTtkpmLDRH_A1i3Au6blmI1g3JQlrKiiPgZ85d-UKk_G17");

function isS09AcceptanceListing(body: Record<string, unknown>): boolean {
  try {
    return typeof body.item_address === "string" &&
      typeof body.wallet_address === "string" &&
      Address.parse(body.item_address).equals(S09_ACCEPTANCE_NFT) &&
      Address.parse(body.wallet_address).equals(S09_ACCEPTANCE_SELLER);
  } catch {
    return false;
  }
}

// The public listing API MUST never fall back to a legacy V2 address.
function listingConfiguration(body: Record<string, unknown>) {
  const configured = Deno.env.get("V3_MAINNET_MARKETPLACE_ADDRESS")?.trim();
  if (!configured || !Address.parse(configured).equals(V3_MAINNET_MARKETPLACE)) {
    throw new Error("S09 V3 Mainnet Marketplace binding is missing or mismatched");
  }
  return {
    marketplace: V3_MAINNET_MARKETPLACE.toString({ testOnly: false, bounceable: true }),
    escrow: V3_MAINNET_ESCROW.toString({ testOnly: false, bounceable: true }),
    // S10 public mode requires the same explicit coordinated release as
    // checkout. In restricted mode retain the exact original S09 scope.
    enabled: (Deno.env.get("V3_MAINNET_S09_RELIST_RELEASE_READY") === "true" &&
      Deno.env.get("V3_MAINNET_S09_ACCEPTANCE_PASSED") === "true" &&
      Deno.env.get("V3_MAINNET_RELEASE_APPROVED") === "true" &&
      Deno.env.get("V3_MAINNET_PER_ORDER_VAULT_SETTLEMENT_READY") === "true" &&
      Deno.env.get("V3_MAINNET_S09_REMOTE_BROADCAST_ENABLED") === "true" &&
      Deno.env.get("V3_MAINNET_CUSTOMER_PURCHASE_ENABLED") === "true") ||
      (Deno.env.get("V3_MAINNET_S09_RELIST_ENABLED") === "true" && isS09AcceptanceListing(body)),
  };
}


// Read the deployed escrow's collection policy before opening a funded
// wallet request. This is the existing NFTEscrowV2 storage layout, not a
// new contract or a client-supplied authorization flag.
const EXPECTED_ESCROW_CODE = 105601242692031745976852338211109620588103537574173828076619767140303197666499n;
const COLLECTION_CODES: Record<string, { kind:number; hashes:string[]; collection?:string }> = {
  username: {kind:1, hashes:["a7a2616a4d639a076c2f67e7cce0423fd2a1c2ee550ad651c1eda16ee13bcaca"], collection:"0:80d78a35f955a14b679faa887ff4cd5bfc0f43b4a4eea2a7e6927f3701b273c2"},
  phone_number: {kind:2, hashes:["5b092991650fbc48b3288b08acc7677b22e4c25d48458c56d2a17f23e806b6b4"], collection:"0:0e41dc1dc3c9067ed24248580e12b3359818d83dee0304fabcf80845eafafdb2"},
  gift: {kind:3, hashes:["8b711e6809672c0335dc61d1da1dcc4059c973248af707bd586245085ea70b32","30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251"]}
};
async function collectionReady(collectionValue:unknown, kindValue:unknown):Promise<boolean> {
  try {
    if(typeof collectionValue!=="string"||typeof kindValue!=="string"||!Object.hasOwn(COLLECTION_CODES,kindValue))return false;
    const collection=Address.parse(collectionValue), policy=COLLECTION_CODES[kindValue];
    if(policy.collection&&collection.toRawString()!==policy.collection)return false;
    const apiKey=Deno.env.get("TONCENTER_MAINNET_API_KEY")??Deno.env.get("TONCENTER_API_KEY");
    if(!apiKey)return false;
    const url=new URL("https://toncenter.com/api/v2/getAddressInformation");
    url.searchParams.set("address",V3_MAINNET_ESCROW.toRawString());
    const response=await fetch(url,{headers:{"X-API-Key":apiKey},redirect:"error",signal:AbortSignal.timeout(12000)});
    if(!response.ok)return false;
    const {ok,result}=await response.json();
    if(ok!==true||result?.state!=="active"||typeof result.code!=="string"||typeof result.data!=="string")return false;
    const code=Cell.fromBoc(Buffer.from(result.code,"base64")), data=Cell.fromBoc(Buffer.from(result.data,"base64"));
    if(code.length!==1||data.length!==1||BigInt("0x"+code[0].hash().toString("hex"))!==EXPECTED_ESCROW_CODE)return false;
    const root=data[0].beginParse();
    if(!root.loadAddress().equals(Address.parse("EQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVA0C7"))||!root.loadAddress().equals(V3_MAINNET_MARKETPLACE))return false;
    root.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
    root.loadDict(Dictionary.Keys.Address(),Dictionary.Values.BigUint(64));
    root.loadUintBig(64);
    root.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.BigUint(64));
    const cb=root.loadRef().beginParse();
    if(root.remainingBits||root.remainingRefs)return false;
    cb.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
    cb.loadRef();cb.loadRef();
    const col=cb.loadRef().beginParse();
    if(cb.remainingBits||cb.remainingRefs)return false;
    const statuses=col.loadDict(Dictionary.Keys.Address(),Dictionary.Values.Uint(8));
    const codes=col.loadDict(Dictionary.Keys.Address(),Dictionary.Values.Cell());
    if(col.remainingBits||col.remainingRefs||statuses.get(collection)!==1)return false;
    const codeCell=codes.get(collection);
    if(!codeCell)return false;
    const item=codeCell.beginParse();
    const kind=item.loadUint(8), hash=item.loadRef().hash().toString("hex");
    return !item.remainingBits&&!item.remainingRefs&&kind===policy.kind&&policy.hashes.includes(hash);
  }catch{return false;}
}

// One selected NFT is checked live immediately before any funded listing.
// Inventory loading does not need to call the public getter for every asset.
async function selectedNftReady(body:Record<string,unknown>,network:"mainnet"|"testnet"="mainnet"):Promise<boolean>{
 try {
  if(typeof body.item_address!=="string"||typeof body.wallet_address!=="string"||typeof body.collection_address!=="string")return false;
  const nft=Address.parse(body.item_address),wallet=Address.parse(body.wallet_address),collection=Address.parse(body.collection_address);
  if(nft.workChain!==0||wallet.workChain!==0||collection.workChain!==0)return false;
  if(body.item_index!==undefined&&(typeof body.item_index!=="string"||!/^\d{1,78}$/.test(body.item_index)||BigInt(body.item_index)>=(1n<<256n)))return false;
  const matches=(index:bigint,owner:Address,col:Address)=>index>=0n&&index<(1n<<256n)&&owner.equals(wallet)&&col.equals(collection)&&(body.item_index===undefined||index===BigInt(body.item_index as string));
  const {url,apiKey:key}=getterRpc(network);
  try {
   if(!key)throw Error("Missing RPC configuration");
   const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json","X-API-Key":key},body:JSON.stringify({address:nft.toRawString(),method:"get_nft_data",stack:[]}),redirect:"error",signal:AbortSignal.timeout(8000)});
   if(!res.ok)throw Error("Getter HTTP "+res.status);
   const data=await res.json(),stack=data.result?.stack??data.stack;
   if(data.ok!==true||data.result?.exit_code!==0||!Array.isArray(stack)||stack.length!==5)throw Error("Unexpected NFT getter stack");
   if(parseNumericStackValue(stack[0])!==-1n)return false;
   const asAddress=(entry:unknown)=>{const s=cellFromStackEntry(entry,"slice").beginParse(),a=s.loadAddress();s.endParse();return a;};
   return matches(parseNumericStackValue(stack[1]),asAddress(stack[3]),asAddress(stack[2]));
  }catch{
   const key=network==="mainnet"?Deno.env.get("TONAPI_API_KEY"):undefined;
   const host=network==="testnet"?"https://testnet.tonapi.io":"https://tonapi.io";
   const res=await fetch(`${host}/v2/blockchain/accounts/${encodeURIComponent(nft.toRawString())}/methods/get_nft_data`,{headers:key?{Authorization:"Bearer "+key}:{},redirect:"error",signal:AbortSignal.timeout(8000)});
   if(!res.ok)return false;
   const data=await res.json(),d=data.decoded;
   return data.success===true&&data.exit_code===0&&d?.init===true&&typeof d.index==="string"&&/^\d{1,78}$/.test(d.index)&&matches(BigInt(d.index),Address.parse(d.owner_address),Address.parse(d.collection_address));
  }
 }catch{return false;}
}

async function v4MainnetPreflight(binding:V4MainnetBinding,body:Record<string,unknown>):Promise<boolean>{
 try{
  const key=getterRpc("mainnet").apiKey;
  if(!key||typeof body.collection_address!=="string"||typeof body.kind!=="string"||!Object.hasOwn(COLLECTION_CODES,body.kind))return false;
  const policy=COLLECTION_CODES[body.kind],collection=Address.parse(body.collection_address);
  if(policy.collection&&collection.toRawString()!==policy.collection)return false;
  for(const [address,hash] of [[binding.marketplace,binding.marketplaceCodeHash],[binding.escrow,binding.escrowCodeHash]]){
   if(!/^[0-9a-f]{64}$/.test(hash))return false;
   const url=new URL("https://toncenter.com/api/v2/getAddressInformation");url.searchParams.set("address",address);
   const response=await fetch(url,{headers:{"X-API-Key":key},redirect:"error",signal:AbortSignal.timeout(12000)});
   if(!response.ok)return false;
   const {ok,result}=await response.json();
   if(ok!==true||result?.state!=="active"||typeof result.code!=="string"||typeof result.data!=="string")return false;
   const code=Cell.fromBoc(Buffer.from(result.code,"base64")),data=Cell.fromBoc(Buffer.from(result.data,"base64"));
   if(code.length!==1||data.length!==1||code[0].hash().toString("hex")!==hash)return false;
   const root=data[0].beginParse();
   if(!root.loadAddress().equals(Address.parse(binding.owner)))return false;
   if(!root.loadAddress().equals(Address.parse(address===binding.marketplace?binding.escrow:binding.marketplace)))return false;
  }
  if(await runGetMethod(binding.marketplace,"unifiedListingProtocolV4")!==1n||await runGetMethod(binding.escrow,"unifiedListingProtocolV4")!==1n)return false;
  for(const method of ["escrowConfiguredV2","treasuryConfiguredV2","marketplaceReserveCoordinatorConfiguredV3"]){
   if(await runGetMethod(binding.marketplace,method)!==-1n)return false;
  }
  const arg=beginCell().storeAddress(collection).endCell().toBoc().toString("base64");
  let ready=false;
  for(const hash of policy.hashes){
   if(await runGetMethod(binding.escrow,"singleApprovalCollectionReadyV4",[["tvm.Slice",arg],["num","0x"+policy.kind.toString(16)],["num","0x"+hash]])===-1n){ready=true;break;}
  }
  return ready&&await selectedNftReady(body);
 }catch{return false;}
}

// Fixed mainnet binding, independently checked against active code and owner.
async function v4AdminSnapshot(binding:V4MainnetBinding){
 const key=getterRpc("mainnet").apiKey;
 if(!key)throw Error("V4 RPC unavailable");
 for(const [address,peer,hash] of [[binding.marketplace,binding.escrow,binding.marketplaceCodeHash],[binding.escrow,binding.marketplace,binding.escrowCodeHash]]){
  if(!/^[0-9a-f]{64}$/.test(hash))throw Error("V4 code hash missing");
  const url=new URL("https://toncenter.com/api/v2/getAddressInformation");url.searchParams.set("address",address);
  const response=await fetch(url,{headers:{"X-API-Key":key},redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error("V4 account unavailable");
  const {ok,result}=await response.json();
  if(ok!==true||result?.state!=="active"||typeof result.code!=="string"||typeof result.data!=="string")throw Error("V4 account inactive");
  const code=Cell.fromBoc(Buffer.from(result.code,"base64")),data=Cell.fromBoc(Buffer.from(result.data,"base64"));
  if(code.length!==1||data.length!==1||code[0].hash().toString("hex")!==hash)throw Error("V4 code mismatch");
  const root=data[0].beginParse();
  if(!root.loadAddress().equals(Address.parse(binding.owner))||!root.loadAddress().equals(Address.parse(peer)))throw Error("V4 owner or peer mismatch");
 }
 const [mp,ep,purchase,intake,fee,rate,expiry,rateObserved,oracle]=await Promise.all([
  runGetMethod(binding.marketplace,"unifiedListingProtocolV4"),runGetMethod(binding.escrow,"unifiedListingProtocolV4"),
  runGetMethod(binding.marketplace,"purchasePausedV4"),runGetMethod(binding.escrow,"intakePausedV4"),
  runGetMethod(binding.marketplace,"marketplaceFeeBpsV4"),runGetMethod(binding.marketplace,"tonUsdtRateMicrosV4"),
  runGetMethod(binding.marketplace,"tonUsdtRateExpiresAtV4"),runGetMethod(binding.marketplace,"tonUsdtRateObservedAtV4"),
  v4OptionalAddress(binding.marketplace,"priceOracleAddressV4",[])
 ]);
 if(mp!==1n||ep!==1n||![0n,-1n].includes(purchase)||![0n,-1n].includes(intake)||fee<0n||fee>500n||rate<0n||rate>1000000000n||expiry<0n||expiry>0xffffffffn)throw Error("V4 control getter mismatch");
 return {owner:Address.parse(binding.owner).toRawString(),marketplace:Address.parse(binding.marketplace).toString({bounceable:true,testOnly:false}),escrow:Address.parse(binding.escrow).toString({bounceable:true,testOnly:false}),
 purchase:purchase===-1n?1:0,intake:intake===-1n?1:0,fee:Number(fee),rateMicros:rate.toString(),rateExpiresAt:Number(expiry),rateObservedAt:Number(rateObserved),oracle,observedAt:new Date().toISOString()};
}
async function v4OptionalAddress(contractAddress:string,method:"quarantinedSellerV4"|"priceOracleAddressV4",arg:unknown[]):Promise<string|null>{
 const {url,apiKey}=getterRpc("mainnet");
 if(!apiKey)throw Error("V4 RPC unavailable");
 const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json","X-API-Key":apiKey},body:JSON.stringify({address:contractAddress,method,stack:arg}),redirect:"error",signal:AbortSignal.timeout(12000)});
 if(!res.ok)throw Error("Quarantine lookup unavailable");
 const data=await res.json(),values=data.result?.stack??data.stack;
 if(data.ok!==true||data.result?.exit_code!==0||!Array.isArray(values)||values.length!==1)throw Error("Invalid quarantine observation");
 const tag=stackItemTag(values[0])?.toLowerCase().replace("tvm.",""),value=stackItemValue(values[0]);
 if(tag==="null"&&value===null)return null;
 if(tag==="list"&&value&&typeof value==="object"&&"elements" in value&&Array.isArray(value.elements)&&value.elements.length===0)return null;
 const slice=cellFromStackEntry(values[0],"slice").beginParse(),seller=slice.loadAddress();slice.endParse();
 return seller.toRawString();
}
async function v4AdminAction(request:Request,body:Record<string,unknown>):Promise<Response>{
 const fail=(error:string,status=503)=>jsonResponse({success:false,error,mayBroadcast:false},status);
 const origin=request.headers.get("origin")??"";
 if(!["https://ton-marketplace-cvj.pages.dev","http://localhost:5173"].includes(origin))return fail("Origin not allowed",403);
 const token=(request.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i)?.[1];
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_ANON_KEY")??JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")??"{}").default;
 if(!token||!url||!key)return fail("Admin session unavailable",401);
 const auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:identity,error}=await auth.auth.getUser(token);
 if(error||identity.user?.id!=="0744f173-3f36-438f-b265-9cb3be95ad78"||identity.user.is_anonymous)return fail("Admin identity required",403);
 const binding=getV4MainnetBinding();
 if(!binding)return fail("统一 V4 尚未绑定最终主网合约，禁止链上操作");
 const state=await v4AdminSnapshot(binding);
 if(body.action==="v4-admin-chain-state")return jsonResponse({success:true,state,mayBroadcast:false});
 if(body.action==="v4-admin-custody"||body.action==="v4-admin-custody-prepare"){
  if(typeof body.item!=="string"||body.item.length>128)return fail("Invalid NFT address",400);
  const nft=Address.parse(body.item);
  if(nft.workChain!==0)return fail("Invalid NFT workchain",400);
  const arg=[["tvm.Slice",beginCell().storeAddress(nft).endCell().toBoc().toString("base64")]];
  const id=await runGetMethod(binding.escrow,"assetEscrowIdV2",arg,true);
  if(id===-1n){
   if(body.action!=="v4-admin-custody")return fail("No active escrow record",409);
   const quarantinedSeller=await v4OptionalAddress(binding.escrow,"quarantinedSellerV4",arg);
   return jsonResponse({success:true,record:null,quarantinedSeller,mayBroadcast:false});
  }
  const rec=parseEscrowRecord(await runGetMethodCell(binding.escrow,"escrowRecordV2",[["num","0x"+id.toString(16)]]));
  if(rec.escrowId!==id||!Address.parse(rec.nftItem).equals(nft))return fail("NFT record mismatch",409);
  const stillHeld=await selectedNftReady({item_address:rec.nftItem,wallet_address:binding.escrow,collection_address:rec.collection,item_index:rec.itemIndex.toString()});
  const marketId=await runGetMethod(binding.marketplace,"assetProductIdV2",arg,true);
  const eligible=unregisteredReturnEligible(rec,stillHeld,marketId);
  if(body.action==="v4-admin-custody")return jsonResponse({success:true,record:{escrowId:id.toString(),status:rec.status,productId:rec.productId.toString(),seller:rec.seller,nft:rec.nftItem,custodyVerified:stillHeld,returnEligible:eligible},quarantinedSeller:null,mayBroadcast:false});
  const {data:claims,error:claimsError}=await auth.auth.getClaims(token);
  if(claimsError||claims?.claims.sub!==identity.user.id||claims?.claims.aal!=="aal2")return fail("管理员双因素验证未完成",403);
  if(!eligible||body.escrowId!==id.toString()||typeof body.seller!=="string"||!Address.parse(body.seller).equals(Address.parse(rec.seller)))return fail("托管状态已变化或不允许退回",409);
  if(typeof body.wallet!=="string"||!Address.parse(body.wallet).equals(Address.parse(binding.owner))||body.confirmation!=="CONFIRM"||
   typeof body.reason!=="string"||body.reason.trim().length<5||body.reason.length>500||typeof body.requestId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.requestId))return fail("Owner wallet or confirmation invalid",400);
  const secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!secret)return fail("Audit unavailable");
  const validUntil=Math.floor(Date.now()/1000)+120;
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {error:auditError}=await db.from("v4_admin_custody_preparations").insert({request_id:body.requestId,actor:identity.user.id,escrow_address:Address.parse(binding.escrow).toRawString(),escrow_id:id.toString(),nft_address:rec.nftItem,seller_address:rec.seller,reason:body.reason.trim(),expires_at:new Date(validUntil*1000).toISOString()});
  if(auditError)return fail("操作准备记录写入失败",409);
  const payload=beginCell().storeUint(0x71b00403,32).storeUint(id,64).endCell().toBoc().toString("base64");
  return jsonResponse({success:true,owner:state.owner,network:"-239",destination:state.escrow,amount:"150000000",payload,validUntil,escrowId:id.toString(),seller:rec.seller,mayBroadcast:false});
 }
 if(body.action==="v4-admin-rate-prepare")return fail("定时链上汇率已停用，请使用链下报价服务",410);
 if(body.action!=="v4-admin-chain-prepare")return fail("Unsupported admin operation",400);
 const {data:claims,error:claimsError}=await auth.auth.getClaims(token);
 if(claimsError||claims?.claims.sub!==identity.user.id||claims?.claims.aal!=="aal2")return fail("管理员双因素验证未完成",403);
 if(typeof body.wallet!=="string"||!Address.parse(body.wallet).equals(Address.parse(binding.owner))||body.confirmation!=="CONFIRM"||
  typeof body.reason!=="string"||body.reason.trim().length<5||body.reason.length>500||typeof body.requestId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.requestId))return fail("Owner wallet or confirmation invalid",400);
 const change=v4AdminChange(body.operation,body.expected,body.next);
 const current=body.operation==="purchase"?state.purchase:body.operation==="intake"?state.intake:state.fee;
 if(change.expected!==current)return fail("链上状态已变化，请刷新后再操作",409);
 const destination=change.target==="escrow"?state.escrow:state.marketplace;
 const payload=beginCell().storeUint(change.opcode,32).storeUint(change.expected,change.bits).storeUint(change.next,change.bits).endCell().toBoc().toString("base64");
 const validUntil=Math.floor(Date.now()/1000)+120;
 const secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
 if(!secret)return fail("Audit unavailable");
 const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
 const {error:auditError}=await db.from("v4_admin_chain_preparations").insert({request_id:body.requestId,actor:identity.user.id,operation:body.operation,expected_value:change.expected,new_value:change.next,contract_address:Address.parse(destination).toRawString(),reason:body.reason.trim(),expires_at:new Date(validUntil*1000).toISOString()});
 if(auditError)return fail("操作准备记录写入失败，禁止发起钱包请求",409);
 return jsonResponse({success:true,owner:state.owner,network:"-239",destination,amount:"50000000",payload,validUntil,mayBroadcast:false});
}

Deno.serve(async (request: Request) => {
  const corsResponse = handleCors(request);
  if (corsResponse) return corsResponse;

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "Invalid request body" }, 400);
    }

    if(["v4-admin-chain-state","v4-admin-chain-prepare","v4-admin-custody","v4-admin-custody-prepare","v4-admin-rate-prepare"].includes(body.action))return await v4AdminAction(request,body);
    // V4 discovers contract-assigned IDs by NFT, not by a guessed next ID.
    // Explicit Testnet isolation: no mainnet switch, write or wallet request.
    // Quote the exact V4 catalog identity. This is intentionally read-only:
    // no unsigned intent, order row, wallet message or settlement task.
    if(body.action==="v4-checkout-quote"){
      const binding=getV4MainnetBinding();
      const closed={success:false,chain_version:"v4-mainnet",network_global_id:-239,checkout_enabled:false,maySign:false,mayBroadcast:false};
      if(!binding||!v4MainnetReleaseReady(k=>Deno.env.get(k)))return jsonResponse({...closed,error:"V4 checkout not released"},503);
      if(body.network_global_id!==-239||typeof body.marketplace_address!=="string"||
         !Address.parse(body.marketplace_address).equals(Address.parse(binding.marketplace))||
         typeof body.product_id!=="string"||!/^[1-9][0-9]{0,19}$/.test(body.product_id)||
         typeof body.price_nano!=="string"||!/^[1-9][0-9]{0,35}$/.test(body.price_nano)||
         typeof body.item_address!=="string"||typeof body.seller_address!=="string")
        return jsonResponse({...closed,error:"Invalid V4 quote identity"},400);
      const id=BigInt(body.product_id),price=BigInt(body.price_nano),market=Address.parse(binding.marketplace).toRawString(),escrow=Address.parse(binding.escrow).toRawString();
      if(id>UINT64_MAX||price+200000000n>=(1n<<120n))return jsonResponse(closed,400);
      const nft=Address.parse(body.item_address),seller=Address.parse(body.seller_address);
      if(nft.workChain!==0||seller.workChain!==0||seller.equals(Address.parse(escrow)))return jsonResponse(closed,400);
      const idArg=(id:bigint)=>[["num","0x"+id.toString(16)]];
      const product=parseMarketplaceProduct(await runGetMethodCell(market,"productV2",idArg(id)));
      const kind=Object.keys(COLLECTION_CODES).find(k=>COLLECTION_CODES[k].kind===product.kind);
      if(!kind||product.escrowId<1n||product.queryId<1n)return jsonResponse(closed,409);
      const arg=[["tvm.Slice",beginCell().storeAddress(nft).endCell().toBoc().toString("base64")]];
      const [record,productIndex,escrowIndex,orderId,ready]=await Promise.all([
        runGetMethodCell(escrow,"escrowRecordV2",idArg(product.escrowId)).then(parseEscrowRecord),
        runGetMethod(market,"assetProductIdV2",arg,true),
        runGetMethod(escrow,"assetEscrowIdV2",arg,true),
        runGetMethod(market,"orderIdForProductV2",idArg(id),true),
        v4MainnetPreflight(binding,{item_address:nft.toRawString(),wallet_address:escrow,collection_address:product.collection,item_index:product.itemIndex.toString(),kind})
      ]);
      if(!ready||productIndex!==id||escrowIndex!==product.escrowId||orderId!==-1n||
         !matchV4ListingReceipt({productId:id,escrowId:product.escrowId,seller:seller.toRawString(),nftItem:nft.toRawString(),collection:product.collection,itemIndex:product.itemIndex,kind:product.kind,price},product,record))
        return jsonResponse({...closed,error:"V4 listing or custody no longer matches"},409);
      if(await runGetMethod(market,"purchasePausedV4")!==0n)return jsonResponse({...closed,error:"V4 on-chain purchase paused"},503);
      const [anchor,listingExpiry,fee,key,network,protocol]=await Promise.all([
        runGetMethod(market,"listingAnchorMicrosV4",idArg(id)),runGetMethod(market,"listingExpiryV4",idArg(id)),runGetMethod(market,"marketplaceFeeBpsV4"),runGetMethod(market,"quotePublicKeyV4"),runGetMethod(market,"quoteNetworkV4"),runGetMethod(market,"signedQuoteProtocolV4")]);
      if(protocol!==1n||network!==-239n||anchor<0n||anchor>1000000000000000n||listingExpiry<0n||listingExpiry>0xffffffffn||fee<0n||fee>500n||(listingExpiry!==0n&&listingExpiry<=BigInt(Math.floor(Date.now()/1000))))return jsonResponse(closed,409);
      if(!await v4ControlAllows("checkout",kind,nft.toRawString().toLowerCase(),anchor!==0n))
        return jsonResponse({...closed,error:"V4 checkout paused or control unavailable"},503);
      const rate=anchor>0n?await cachedV4Rate():null;
      if(anchor>0n&&key<=0n)return jsonResponse(closed,503);
      const gross=rate?quoteAnchorNano(anchor.toString(),rate.micros):price;
      return jsonResponse({...closed,success:true,quote_verified:true,marketplace_address:market,product_id:id.toString(),
        nft_item_address:nft.toRawString(),seller_address:seller.toRawString(),price_nano:gross.toString(),catalog_price_nano:price.toString(),
        anchor_micros:anchor.toString(),listing_expiry:Number(listingExpiry),fee_bps:Number(fee),quote_key:key.toString(),rate_micros:rate?.micros??null,rate_observed_at:rate?.observedAt??null,rate_expires_at:rate?.expiresAt??null,
        reserve_nano:"200000000",total_nano:(gross+200000000n).toString()});
    }
    if(body.action==="v4-unified-rate"){
      const binding=getV4MainnetBinding();
      if(!binding||!v4MainnetReleaseReady(k=>Deno.env.get(k)))return jsonResponse({success:false,error:"V4 release closed"},503);
      if(!await v4ControlAllows("rate"))return jsonResponse({success:false,error:"V4 rate service paused or unavailable"},503);
      const rate=await cachedV4Rate();
      return jsonResponse({success:true,chain_version:"v4-mainnet",network_global_id:-239,unified_protocol:1,marketplace_address:binding.marketplace,rate_micros:rate.micros,expires_at:rate.expiresAt,observed_at:rate.observedAt});
    }
    if(body.action==="v4-listing-prepare"){
      const binding=getV4MainnetBinding();
      if(body.network_global_id!==-239||!binding||!v4MainnetReleaseReady(k=>Deno.env.get(k)))
        return jsonResponse({success:false,listing_enabled:false,error:"V4 Mainnet release not enabled"},503);
      if(await runGetMethod(binding.escrow,"intakePausedV4")!==0n)return jsonResponse({success:false,listing_enabled:false,error:"V4 on-chain intake paused"},503);
      const terms=parseUnifiedSaleTerms(body.sale_terms),now=Math.floor(Date.now()/1000);
      if(terms.expiresAt!==0&&(terms.expiresAt<=now+330||terms.expiresAt>now+31536000))throw Error("Invalid listing expiry");
      if(typeof body.price!=="string"||!/^\d+(\.\d{1,9})?$/.test(body.price))throw Error("Invalid listing price");
      const price=toNano(body.price);
      if(price<=0n||price>1000000000000000000n)throw Error("Invalid listing price");
      const rate=await cachedV4Rate();
      if(rate.expiresAt<=now+30||(terms.anchorMicros!=="0"&&quoteAnchorNano(terms.anchorMicros,rate.micros)!==price))throw Error("Rate changed; refresh before requesting wallet");
      const policy=newListingPricePolicy({priceNano:price,rateMicros:rate.micros,anchorMicros:terms.anchorMicros,mode:"fixed",durationSeconds:terms.expiresAt===0?0:terms.expiresAt-now});
      if(policy)return jsonResponse({success:false,listing_enabled:false,code:policy,error:policy==="LISTING_BELOW_MINIMUM"?"Minimum listing price is 6.15 USD equivalent":"Fixed-price listings above 8,001 USD equivalent may last at most 30 days"},400);
      const ready=await v4MainnetPreflight(binding,body);
      if(!ready||typeof body.item_address!=="string"||!await v4ControlAllows("listing",body.kind,Address.parse(body.item_address).toRawString().toLowerCase(),terms.anchorMicros!=="0"))
        return jsonResponse({success:false,listing_enabled:false,error:"V4 listing paused or control unavailable"},503);
      const nft=Address.parse(body.item_address as string).toRawString().toLowerCase();
      const {data:available,error:availabilityError}=await rateDb().rpc("v4_fixed_listing_available",{p_nft:nft});
      if(availabilityError)return jsonResponse({success:false,listing_enabled:false,error:"Listing identity service unavailable"},503);
      if(available!==true)return jsonResponse({success:false,listing_enabled:false,code:"NFT_LISTING_CONFLICT",error:"NFT already listed or has a pending auction request"},409);
      const {data:snapshot,error:snapshotError}=await rateDb().rpc("v4_record_fixed_preflight",{
        p_nft:nft,p_seller:Address.parse(String(body.wallet_address)).toRawString().toLowerCase(),p_price:price.toString(),p_anchor:terms.anchorMicros,p_duration:terms.expiresAt===0?0:terms.expiresAt-now,p_rate:rate.micros,p_observed:rate.observedAt});
      if(snapshotError||typeof snapshot!=="string")return jsonResponse({success:false,listing_enabled:false,error:"Listing quote changed or unavailable; retry before wallet confirmation"},503);
      return jsonResponse({success:ready,chain_version:"v4-mainnet",network_global_id:-239,unified_protocol:1,sale_terms:terms,marketplace_address:binding.marketplace,escrow_address:binding.escrow,listing_enabled:ready,admission_snapshot_id:snapshot,mayBroadcast:false});
    }
    if (body.action === "v4-testnet-listing-status"||body.action==="v4-listing-status") {
      const testnet=body.action==="v4-testnet-listing-status";
      const binding=testnet?null:getV4MainnetBinding();
      if(!testnet&&!binding)return jsonResponse({success:false,error:"V4 Mainnet binding unavailable"},503);
      const network=testnet?"testnet":"mainnet";
      const globalId=testnet?-3:-239;
      const marketAddress=testnet?V4_TESTNET_MARKETPLACE:Address.parse(binding!.marketplace);
      const escrowAddress=testnet?V4_TESTNET_ESCROW:Address.parse(binding!.escrow);
      if (body.network_global_id !== globalId ||
          typeof body.wallet_address !== "string" ||
          typeof body.item_address !== "string" ||
          typeof body.collection_address !== "string" ||
          typeof body.item_index !== "string" || !/^\d{1,78}$/.test(body.item_index) ||
          typeof body.price !== "string" || !/^\d+(\.\d{1,9})?$/.test(body.price)) {
        return jsonResponse({success:false,error:"Invalid V4 Testnet listing identity"},400);
      }
      const seller=Address.parse(body.wallet_address),nft=Address.parse(body.item_address),collection=Address.parse(body.collection_address);
      const index=BigInt(body.item_index),price=toNano(body.price);
      const kinds:Record<string,number>={username:1,phone_number:2,gift:3};
      const kind=typeof body.kind==="string"&&Object.hasOwn(kinds,body.kind)?kinds[body.kind]:0;
      if([seller,nft,collection].some(a=>a.workChain!==0)||!kind||index>=(1n<<256n)||price<=0n||price>toNano("1000000000")||
        seller.equals(escrowAddress)||nft.equals(escrowAddress)||nft.equals(marketAddress))
        return jsonResponse({success:false,error:"Invalid V4 Testnet listing identity"},400);
      const marketplace=marketAddress.toRawString(),escrow=escrowAddress.toRawString();
      const arg=[["tvm.Slice",beginCell().storeAddress(nft).endCell().toBoc().toString("base64")]];
      const [productId,escrowId]=await Promise.all([
        runGetMethod(marketplace,"assetProductIdV2",arg,true,network),
        runGetMethod(escrow,"assetEscrowIdV2",arg,true,network)
      ]);
      const common={success:true,chain_version:testnet?"v4-testnet":"v4-mainnet",network_global_id:globalId,marketplace_address:marketplace,escrow_address:escrow,listing_enabled:false,mayBroadcast:false};
      // A missing index can mean a pending callback, completed sale, returned
      // NFT or lagging RPC. Never conclude a previous transfer is safe to repeat.
      if(productId<1n||escrowId<1n)return jsonResponse({...common,receipt_status:"not-active",retry_allowed:false});
      const idArg=(id:bigint)=>[["num","0x"+id.toString(16)]];
      const [product,record]=await Promise.all([
        runGetMethodCell(marketplace,"productV2",idArg(productId),network).then(parseMarketplaceProduct),
        runGetMethodCell(escrow,"escrowRecordV2",idArg(escrowId),network).then(parseEscrowRecord)
      ]);
      let terms:ReturnType<typeof parseUnifiedSaleTerms>|null=null;
      if(!testnet){
        terms=parseUnifiedSaleTerms(body.sale_terms);
        if(await runGetMethod(marketplace,"unifiedListingProtocolV4")!==1n||await runGetMethod(escrow,"unifiedListingProtocolV4")!==1n)throw Error("Unified ABI required");
        assertUnifiedOriginalReceipt((await runGetMethodCell(marketplace,"originalListingExtraCellV4",idArg(escrowId))).beginParse(),{itemIndex:index,kind,price,terms});
      }
      const matched=matchV4ListingReceipt({productId,escrowId,seller:seller.toRawString(),nftItem:nft.toRawString(),collection:collection.toRawString(),itemIndex:index,kind,price:testnet?price:product.price},product,record);
      if(!matched)return jsonResponse({...common,receipt_status:"pending-or-mismatch",retry_allowed:false});
      const ownerMatches=await selectedNftReady({...body,wallet_address:escrow},network);
      if(!ownerMatches)return jsonResponse({...common,receipt_status:"ownership-unconfirmed",retry_allowed:false});
      return jsonResponse({...common,receipt_status:"active",product_id:productId.toString(),escrow_id:escrowId.toString(),query_id:product.queryId.toString(),price_nano:product.price.toString(),...(terms?{unified_protocol:1,sale_terms:terms}:{}),retry_allowed:false});
    }

    if (body.action === "next-listing-ids") {
      const config = listingConfiguration(body);
      const { marketplace, escrow } = config;
      const [
        nextProductId,
        nextQueryId,
        escrowConfigured,
        treasuryConfigured,
        coordinatorConfigured,
      ] = await Promise.all([
        runGetMethod(marketplace, "nextProductIdV2"),
        runGetMethod(marketplace, "nextQueryIdV2"),
        runGetMethod(marketplace, "escrowConfiguredV2"),
        runGetMethod(marketplace, "treasuryConfiguredV2"),
        runGetMethod(marketplace, "marketplaceReserveCoordinatorConfiguredV3"),
      ]);

      if (
        nextProductId <= 0n || nextProductId > UINT64_MAX ||
        nextQueryId <= 0n || nextQueryId > UINT64_MAX
      ) {
        throw new Error("Marketplace V2 returned invalid listing identifiers");
      }

      const itemReady = await selectedNftReady(body);
      return jsonResponse({
        success: true,
        item_ready: itemReady,
        next_product_id: nextProductId.toString(),
        next_query_id: nextQueryId.toString(),
        marketplace_address: marketplace,
        escrow_address: escrow,
        escrow_configured: escrowConfigured === -1n,
        treasury_configured: treasuryConfigured === -1n,
        listing_enabled: config.enabled && escrowConfigured === -1n && treasuryConfigured === -1n && coordinatorConfigured === -1n && itemReady,
        collection_ready: await collectionReady(body.collection_address, body.kind),
        chain_version: "v3-mainnet",
      });
    }

    if (body.action === "recover-unregistered-listing") {
      // Read-only. Never infer absence from an RPC failure or an elapsed timer.
      // A real pending chain registration remains immutable and is preserved.
      const config=listingConfiguration(body);
      if(typeof body.product_id!=="string"||!/^\d{1,20}$/.test(body.product_id)||
         typeof body.query_id!=="string"||!/^\d{1,20}$/.test(body.query_id)||
         typeof body.item_address!=="string"||typeof body.item_index!=="string"||
         typeof body.wallet_address!=="string"||typeof body.collection_address!=="string") {
        return jsonResponse({success:false,error:"Invalid recovery identity"},400);
      }
      const id=BigInt(body.product_id),query=BigInt(body.query_id),item=Address.parse(body.item_address);
      if(id<=0n||query<=0n||id>UINT64_MAX||query>UINT64_MAX||item.workChain!==0)return jsonResponse({success:false,error:"Invalid recovery identity"},400);
      const arg=beginCell().storeAddress(item).endCell().toBoc().toString("base64");
      const [nextProduct,nextQuery,assetProduct,assetEscrow,escrowId,ownerMatches]=await Promise.all([
        runGetMethod(config.marketplace,"nextProductIdV2"),
        runGetMethod(config.marketplace,"nextQueryIdV2"),
        runGetMethod(config.marketplace,"assetProductIdV2",[["tvm.Slice",arg]],true),
        runGetMethod(config.escrow,"assetEscrowIdV2",[["tvm.Slice",arg]],true),
        runGetMethod(config.escrow,"escrowIdForQueryV2",[["num","0x"+query.toString(16)]]),
        selectedNftReady(body),
      ]);
      let oldEscrowMatches=false;
      if(escrowId!==0n){
        const record=parseEscrowRecord(await runGetMethodCell(config.escrow,"escrowRecordV2",[["num","0x"+escrowId.toString(16)]]));
        // A query reused by an unrelated NFT must not block recovery.
        oldEscrowMatches=record.nftItem===item.toRawString();
      }
      const noReservation=assetProduct===-1n&&assetEscrow===-1n&&!oldEscrowMatches&&ownerMatches;
      const superseded=nextProduct>id||nextQuery>query;
      const sameIdentifiers=nextProduct===id&&nextQuery===query;
      return jsonResponse({success:true,no_reservation:noReservation,identifiers_superseded:superseded,
        same_identifiers:sameIdentifiers,asset_product_id:assetProduct===-1n?null:assetProduct.toString(),
        old_escrow_matches:oldEscrowMatches,owner_matches:ownerMatches,mayBroadcast:false});
    }

    if (body.action === "escrow-registration") {
      const config = listingConfiguration(body);
      const { escrow } = config;
      if (
        typeof body.query_id !== "string" ||
        !/^[0-9]{1,20}$/.test(body.query_id)
      ) {
        return jsonResponse({ error: "Invalid query_id" }, 400);
      }

      const queryId = BigInt(body.query_id);
      if (queryId <= 0n || queryId > UINT64_MAX) {
        return jsonResponse({ error: "Invalid query_id" }, 400);
      }

      const escrowId = await runGetMethod(
        escrow,
        "escrowIdForQueryV2",
        [["num", `0x${queryId.toString(16)}`]],
      );

      if (escrowId === 0n) {
        return jsonResponse({ success: true, registered: false, escrow_id: "0", listing_enabled: config.enabled });
      }

      const recordCell = await runGetMethodCell(
        escrow,
        "escrowRecordV2",
        [["num", `0x${escrowId.toString(16)}`]],
      );
      const record = parseEscrowRecord(recordCell);
      const hasExpectedFields =
        typeof body.product_id === "string" &&
        typeof body.wallet_address === "string" &&
        typeof body.item_address === "string" &&
        typeof body.collection_address === "string" &&
        typeof body.item_index === "string" &&
        typeof body.kind === "string";

      let matches = hasExpectedFields && record.escrowId === escrowId && record.queryId === queryId;
      if (hasExpectedFields) {
        const kindMap: Record<string, number> = { username: 1, phone_number: 2, gift: 3 };
        matches = matches &&
          record.productId === BigInt(body.product_id) &&
          record.seller === Address.parse(body.wallet_address).toRawString() &&
          record.nftItem === Address.parse(body.item_address).toRawString() &&
          record.collection === Address.parse(body.collection_address).toRawString() &&
          record.itemIndex === BigInt(body.item_index) &&
          record.kind === kindMap[body.kind];
      }

      let priceVerified = false;
      let chainPriceNano: string | null = null;
      if (matches && typeof body.price === "string") {
        const product = parseMarketplaceProduct(await runGetMethodCell(config.marketplace, "productV2", [["num", "0x" + record.productId.toString(16)]]));
        chainPriceNano = product.price.toString();
        priceVerified = product.id === record.productId && product.queryId === queryId &&
          product.seller === record.seller && product.nftItem === record.nftItem &&
          product.collection === record.collection && product.itemIndex === record.itemIndex &&
          product.kind === record.kind && product.price === toNano(body.price) &&
          ((record.status === 0 && product.status === 1 && product.escrowId === 0n) ||
           (record.status === 1 && product.status === 2 && product.escrowId === escrowId));
      }
      return jsonResponse({
        price_verified: priceVerified,
        chain_price_nano: chainPriceNano,
        success: true,
        registered: matches && (record.status === 0 || record.status === 1),
        record_matches: matches,
        escrow_id: escrowId.toString(),
        record_status: record.status,
        listing_enabled: config.enabled,
      });
    }

    return jsonResponse({ error: "Unsupported action" }, 400);
  } catch (error) {
    return jsonResponse({
      success: false,
      error: error instanceof Error
        ? error.message
        : "Marketplace V2 state lookup failed",
    }, 503);
  }
});
