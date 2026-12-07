// S09 VPS Mainnet observer: read-only by default. An independent, explicitly
// enabled native Lite Client proof continuation may promote payment ONLY;
// neither path signs, submits wallet messages, or marks delivery complete.
import { lstatSync, readFileSync, writeFileSync, renameSync, openSync, closeSync, existsSync, unlinkSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

function privateToken(path) {
  if (typeof path !== "string" || !path.startsWith("/")) throw Error("Absolute token path required");
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || stat.size > 1024) {
    throw Error("Operator token file must be private and regular");
  }
  const token = readFileSync(path, "utf8").trim();
  if (token.length < 32 || token.length > 256) throw Error("Invalid scoped operator token");
  return token;
}
// A production observer can report order identities to the local settlement
// integration without giving its database observations signing authority.
// This optional callback receives only untrusted discovery counters and is
// deliberately not capable of enqueueing settlement or signer packets.
export async function reconcileMainnetOnce({ url, anonKey, token, cursor = null, fetcher = fetch, onObservation = null }) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== "https:" || !/^[a-z0-9-]+\.supabase\.co$/.test(endpoint.hostname) ||
      endpoint.pathname !== "/functions/v1/admin-reconcile-v3-mainnet-orders" ||
      endpoint.search || endpoint.hash || endpoint.username || endpoint.password || endpoint.port) {
    throw Error("Unexpected Supabase Mainnet endpoint");
  }
  if (typeof anonKey !== "string" || anonKey.length < 20 ||
      typeof token !== "string" || token.length < 32) throw Error("Missing observer configuration");
  if (cursor !== null && (typeof cursor !== "string" || !/^[1-9][0-9]*$/.test(cursor))) {
    throw Error("Invalid Mainnet historical scan cursor");
  }
  // Keep live customer reconciliation responsive even during older history
  // pagination. An existing indexed payment must be checked on every poll,
  // without waiting for the history-index endpoint to finish.
  const liveScan = (async () => {
    const response = await fetcher(endpoint.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/json", apikey: anonKey,
        authorization: "Bearer " + anonKey, "x-v3-reconcile-token": token,
      },
      body: JSON.stringify({ mode: "scan" }), redirect: "error",
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) throw Error("Mainnet observer HTTP " + response.status);
    const data = await response.json();
    if (data?.success !== true || data.maySign !== false || data.mayBroadcast !== false ||
        !Number.isInteger(data.scanned) || data.scanned < 0 || data.scanned > 5 ||
        !Number.isInteger(data.found) || data.found < 0 || data.found > data.scanned ||
        !Number.isInteger(data.persisted) || data.persisted < 0 || data.persisted > data.found) {
      throw Error("Invalid Mainnet observer response");
    }
    return data;
  })();
  const historicIndex = (async () => {
    // Always scan the live chain head even if the history cursor points far
    // into the past. Otherwise new buyer payments can remain undiscovered
    // until an extended historical backfill is finished.
    const indexEndpoint = new URL(endpoint.toString());
    indexEndpoint.pathname = "/functions/v1/admin-index-v3-mainnet-orders";
    async function scanIndex(atCursor) {
      const indexed = await fetcher(indexEndpoint.toString(), {
        method: "POST",
        headers: {
          "content-type": "application/json", apikey: anonKey,
          authorization: "Bearer " + anonKey, "x-v3-reconcile-token": token,
        },
        body: JSON.stringify(atCursor === null ? { mode: "index" } : { mode: "index", end_lt: atCursor }),
        redirect: "error", signal: AbortSignal.timeout(25000),
      });
      if (!indexed.ok) throw Error("Mainnet discovery HTTP " + indexed.status);
      const index = await indexed.json();
      if (index?.nextEndLt !== null && index?.nextEndLt !== undefined &&
          (typeof index.nextEndLt !== "string" || !/^[1-9][0-9]*$/.test(index.nextEndLt))) {
        throw Error("Invalid Mainnet order index pagination boundary");
      }
      if (index?.success !== true || index.maySign !== false || index.mayBroadcast !== false ||
          typeof index.pageLimited !== "boolean" || typeof index.pendingBacklog !== "boolean" ||
          (index.pendingBacklog && !index.pageLimited) ||
          !Number.isInteger(index.scanned) || index.scanned < 0 || index.scanned > 5 ||
          !Number.isInteger(index.inserted) || index.inserted < 0 || index.inserted > index.scanned ||
          !Number.isInteger(index.receipts) || index.receipts < 0 || index.receipts > index.scanned ||
          (index.sold !== undefined &&
           (!Number.isInteger(index.sold) || index.sold < 0 || index.sold > 500))) {
        throw Error("Invalid Mainnet order discovery response");
      }
      return index;
    }
    // Full chain history pages are not proof of an unprocessed purchase backlog.
    // Only actual unindexed purchases should defer the historical scan.
    const head = await scanIndex(null);
    if (cursor === null) return head;
    // Keep the historical cursor while current purchases are catching up.
    // A fresh scan must be allowed to keep closing new customer orders.
    if (head.pendingBacklog === true) return {...head, nextEndLt: cursor};
    const historical = await scanIndex(cursor);
    // Never replace a pending historical cursor with a null page boundary:
    // the endpoint explicitly reports backlog when it cannot advance.
    if (historical.pendingBacklog && historical.nextEndLt === null)
      return {...historical,
        scanned: historical.scanned + head.scanned,
        inserted: historical.inserted + head.inserted,
        receipts: historical.receipts + head.receipts,
        sold: (historical.sold ?? 0) + (head.sold ?? 0),
        nextEndLt: cursor,
      };
    return {...historical,
      scanned: historical.scanned + head.scanned,
      inserted: historical.inserted + head.inserted,
      receipts: historical.receipts + head.receipts,
      sold: (historical.sold ?? 0) + (head.sold ?? 0),
    };
  })();
  const [data,index] = await Promise.all([liveScan,historicIndex]);
  if(onObservation !== null) {
    if(typeof onObservation !== "function") throw Error("Invalid Mainnet read-only observation callback");
    // This is advisory telemetry only; no customer-provided fields, tokens,
    // candidate settlement statements or proof claims cross the boundary.
    await onObservation(Object.freeze({
      networkGlobalId: -239, discovered: index.scanned,
      ordersCreated: index.inserted, persisted: data.persisted,
      maySign: false, mayBroadcast: false
    }));
  }
  return Object.freeze({ discovered: index.scanned, ordersCreated: index.inserted,
    listingsClosed: index.sold ?? 0,
    scanned: data.scanned, found: data.found, persisted: data.persisted,
    nextEndLt: index.nextEndLt ?? null,
    maySign: false, mayBroadcast: false });
}
// Restart-safe, scoped history cursor. The observer reads only a local
// operator-owned file; no database, wallet, or settlement write occurs here.
export function createMainnetHistoryCursorStore(path) {
 if (typeof path !== "string" || !path.startsWith("/") || /testnet/i.test(path)) {
  throw Error("Absolute isolated Mainnet scan cursor path required");
 }
 const parent = lstatSync(dirname(path));
 if (!parent.isDirectory() || parent.isSymbolicLink() || (parent.mode & 0o022) !== 0) {
  throw Error("Private Mainnet cursor directory required");
 }
 const read = () => {
  if (!existsSync(path)) return null;
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || stat.size > 256) {
   throw Error("Unsafe Mainnet scan cursor");
  }
  const raw = readFileSync(path,"utf8").trim();
  if (!/^[1-9][0-9]*$/.test(raw)) throw Error("Invalid Mainnet scan cursor data");
  return raw;
 };
 return {
  read,
  write(value) {
   if (value !== null && (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value))) {
    throw Error("Invalid Mainnet scan cursor value");
   }
   // End-of-history returns to the latest head on the next poll.
   // Check the existing cursor before removing it: never follow symlinks.
   if (value === null) {
    read();
    if (existsSync(path)) unlinkSync(path);
    return;
   }
   const temp = path + ".new";
   // An interrupted atomic replace may leave a .new file behind. Never
   // execute a second scan forever failing EEXIST: validate and discard only
   // our private, fixed-name staging file before a fresh atomic write.
   if (existsSync(temp)) {
    const stale = lstatSync(temp);
    if (!stale.isFile() || stale.isSymbolicLink() ||
        (stale.mode & 0o077) !== 0 || stale.size > 256) {
     throw Error("Unsafe abandoned Mainnet history cursor staging file");
    }
    const previous = readFileSync(temp,"utf8").trim();
    if (!/^[1-9][0-9]*$/.test(previous)) {
     throw Error("Invalid abandoned Mainnet history cursor");
    }
    unlinkSync(temp);
   }
   const fd = openSync(temp,"wx",0o600);
   try { writeFileSync(fd,value+"\n"); }
   finally { closeSync(fd); }
   renameSync(temp,path);
  }
 };
}

export async function syncV4CatalogOnce({url,anonKey,token,cursor=null,fetcher=fetch}) {
  const endpoint=new URL(url);
  if(endpoint.protocol!=="https:"||!/^[a-z0-9-]+\.supabase\.co$/.test(endpoint.hostname)||
     endpoint.pathname!=="/functions/v1/admin-reconcile-v3-mainnet-orders"||
     endpoint.search||endpoint.hash||endpoint.username||endpoint.password||endpoint.port||
     typeof anonKey!=="string"||anonKey.length<20||typeof token!=="string"||token.length<32||token.length>256)
    throw Error("Invalid V4 catalog observer configuration");
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if(cursor!==null&&(typeof cursor!=="string"||!uuid.test(cursor)))throw Error("Invalid V4 catalog cursor");
  endpoint.pathname="/functions/v1/marketplace-v2-state";
  const response=await fetcher(endpoint.toString(),{method:"POST",redirect:"error",signal:AbortSignal.timeout(25000),
    headers:{"content-type":"application/json",apikey:anonKey,authorization:"Bearer "+anonKey,"x-v3-reconcile-token":token},
    body:JSON.stringify({action:"scan-catalog-v4",cursor})});
  if(!response.ok)throw Error("V4 catalog observer HTTP "+response.status);
  const v=await response.json();
  if(v.success!==true||v.maySign!==false||v.mayBroadcast!==false||
     !Number.isInteger(v.scanned)||v.scanned<0||v.scanned>3||
     !Number.isInteger(v.updated)||v.updated<0||!Number.isInteger(v.failed)||v.failed<0||v.updated+v.failed>v.scanned||
     (v.next_cursor!==null&&(typeof v.next_cursor!=="string"||!uuid.test(v.next_cursor)||v.scanned!==3||
        (cursor!==null&&v.next_cursor.toLowerCase()<=cursor.toLowerCase()))))
    throw Error("Invalid V4 catalog observation");
  return Object.freeze({scanned:v.scanned,updated:v.updated,failed:v.failed,nextCursor:v.next_cursor,maySign:false,mayBroadcast:false});
}


export async function indexV4OrdersOnce({url,anonKey,token,marketplace,cursor=null,fetcher=fetch}){
 const endpoint=new URL(url);
 const raw=/^0:[0-9a-f]{64}$/;
 const oldMarket="0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5",oldEscrow="0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f";
 if(endpoint.protocol!=="https:"||!/^[a-z0-9-]+\.supabase\.co$/.test(endpoint.hostname)||
    endpoint.pathname!=="/functions/v1/admin-reconcile-v3-mainnet-orders"||endpoint.search||endpoint.hash||endpoint.username||endpoint.password||endpoint.port||
    typeof anonKey!=="string"||anonKey.length<20||typeof token!=="string"||token.length<32||token.length>256||
    !raw.test(marketplace??"")||[oldMarket,oldEscrow].includes(marketplace))throw Error("Invalid V4 index observer configuration");
 const validCursor=x=>typeof x==="string"&&/^[1-9][0-9]{0,29}$/.test(x);
 if(cursor!==null&&!validCursor(cursor))throw Error("Invalid V4 order cursor");
 endpoint.pathname="/functions/v1/admin-index-v3-mainnet-orders";
 async function read(end){
  const response=await fetcher(endpoint.toString(),{method:"POST",redirect:"error",signal:AbortSignal.timeout(25000),
    headers:{"content-type":"application/json",apikey:anonKey,authorization:"Bearer "+anonKey,"x-v3-reconcile-token":token},
    body:JSON.stringify({mode:"index",chain_version:"v4",...(end===null?{}:{end_lt:end})})});
  if(!response.ok)throw Error("V4 order index HTTP "+response.status);
  const v=await response.json();
  if(v.success!==true||v.chain_version!=="v4"||v.marketplace_raw!==marketplace||v.maySign!==false||v.mayBroadcast!==false||
     !Number.isInteger(v.scanned)||v.scanned<0||v.scanned>5||!Number.isInteger(v.inserted)||v.inserted<0||v.inserted>v.scanned||
     !Number.isInteger(v.receipts)||v.receipts<0||v.receipts>v.scanned||
     (v.sold!==undefined&&(!Number.isInteger(v.sold)||v.sold<0||v.sold>500))||
     typeof v.pageLimited!=="boolean"||typeof v.pendingBacklog!=="boolean"||(v.pendingBacklog&&!v.pageLimited)||
     (v.nextEndLt!==null&&(!validCursor(v.nextEndLt)||(end!==null&&BigInt(v.nextEndLt)>BigInt(end)))))
    throw Error("Invalid V4 indexed observation");
  return v;
 }
 const head=await read(null);
 const history=cursor!==null&&!head.pendingBacklog?await read(cursor):null;
 const next=history?(history.pendingBacklog&&history.nextEndLt===null?cursor:history.nextEndLt):
  cursor!==null&&head.pendingBacklog?cursor:head.nextEndLt;
 return Object.freeze({chainVersion:"v4",marketplace,scanned:head.scanned+(history?.scanned??0),
  inserted:head.inserted+(history?.inserted??0),receipts:head.receipts+(history?.receipts??0),
  sold:(head.sold??0)+(history?.sold??0),nextEndLt:next,maySign:false,mayBroadcast:false});
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!["--once", "--poll"].includes(process.argv[2])) throw Error("Use --once or --poll");
  const mode = process.argv[2];
  const cursorStore = createMainnetHistoryCursorStore(process.env.V3_MAINNET_RECONCILE_CURSOR_FILE);
  let v4CatalogCursor=null;
  let v4OrderCursor=null;
  do {
    try {
      const result = await reconcileMainnetOnce({
        url: process.env.V3_MAINNET_RECONCILE_URL,
        anonKey: process.env.V3_MAINNET_SUPABASE_ANON_KEY,
        token: privateToken(process.env.V3_MAINNET_RECONCILE_TOKEN_FILE),
        cursor: cursorStore.read(),
      });
      cursorStore.write(result.nextEndLt);
      console.log(JSON.stringify({ networkGlobalId: -239, ...result }));
      // Strictly opt-in continuation of the SAME observer poll. The release
      // switch for real customer purchases remains separate and disabled.
      // No proof file => no database finality write, not an error or approval.
      if (process.env.V3_MAINNET_PAYMENT_FINALITY_ENABLED === "true") {
        const {runMainnetPaymentFinalityOnce,runMainnetCompletedOrderFinalityOnce} =
          await import("./v3-mainnet-payment-finality-runner.mjs");
        const finality = await runMainnetPaymentFinalityOnce({
          scopedTokenFile:process.env.V3_MAINNET_PAYMENT_FINALITY_TOKEN_FILE,
          proofDirectory:process.env.V3_MAINNET_PAYMENT_FINALITY_PROOF_DIRECTORY,
          binary:process.env.V3_MAINNET_LITE_CLIENT_BINARY,
          config:process.env.V3_MAINNET_LITE_CLIENT_CONFIG,
        });
        console.log(JSON.stringify(finality));
        const completed = await runMainnetCompletedOrderFinalityOnce({
          scopedTokenFile:process.env.V3_MAINNET_PAYMENT_FINALITY_TOKEN_FILE,
          binary:process.env.V3_MAINNET_LITE_CLIENT_BINARY,
          config:process.env.V3_MAINNET_LITE_CLIENT_CONFIG,
        });
        console.log(JSON.stringify(completed));
      }
    } catch (error) {
      console.error("Mainnet observation failed:", error.message);
      if (mode === "--once") process.exitCode = 1;
    }
    // Separate failure boundary: V4 catalog failures never block legacy orders.
    if(process.env.V4_CATALOG_OBSERVER_ENABLED==="true"){
      try{
        const v=await syncV4CatalogOnce({url:process.env.V3_MAINNET_RECONCILE_URL,anonKey:process.env.V3_MAINNET_SUPABASE_ANON_KEY,
          token:privateToken(process.env.V3_MAINNET_RECONCILE_TOKEN_FILE),cursor:v4CatalogCursor});
        v4CatalogCursor=v.nextCursor;
        console.log(JSON.stringify({version:"v4",catalog:v}));
      }catch(error){console.error("V4 catalog observation failed:",error.message);if(mode==="--once")process.exitCode=1;}
    }
    if(process.env.V4_ORDER_INDEX_OBSERVER_ENABLED==="true"){
      try{
        const v=await indexV4OrdersOnce({url:process.env.V3_MAINNET_RECONCILE_URL,anonKey:process.env.V3_MAINNET_SUPABASE_ANON_KEY,
          token:privateToken(process.env.V3_MAINNET_RECONCILE_TOKEN_FILE),marketplace:process.env.V4_MAINNET_MARKETPLACE_RAW,cursor:v4OrderCursor});
        v4OrderCursor=v.nextEndLt;
        console.log(JSON.stringify(v));
      }catch(error){console.error("V4 order index observation failed:",error.message);if(mode==="--once")process.exitCode=1;}
    }
    // V4 payment-only proof continuation. Separate token and address;
    // does not authorize signing, submission or completed-order writes.
    if(process.env.V4_PAYMENT_FINALITY_ENABLED==="true"){
      try{
        const {runMainnetPaymentFinalityOnce}=await import("./v3-mainnet-payment-finality-runner.mjs");
        if(!process.env.V4_MAINNET_MARKETPLACE_RAW)throw Error("Missing V4 marketplace pin");
        const result=await runMainnetPaymentFinalityOnce({
          scopedTokenFile:process.env.V4_MAINNET_PAYMENT_FINALITY_TOKEN_FILE,
          binary:process.env.V3_MAINNET_LITE_CLIENT_BINARY,config:process.env.V3_MAINNET_LITE_CLIENT_CONFIG,
          v4Marketplace:process.env.V4_MAINNET_MARKETPLACE_RAW});
        console.log(JSON.stringify({chainVersion:"v4",...result}));
      }catch(error){console.error("V4 payment finality failed:",error.message);if(mode==="--once")process.exitCode=1;}
    }
    if(process.env.V4_COMPLETED_ORDER_FINALITY_ENABLED==="true"){
      try{
        const path=process.env.V4_MAINNET_FINALITY_DEPLOYMENT_FILE;
        if(typeof path!=="string"||!path.startsWith("/"))throw Error("V4 deployment file missing");
        const stat=lstatSync(path);
        if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o022)!==0||stat.size>8192)throw Error("Unsafe V4 deployment file");
        const deployment=JSON.parse(readFileSync(path,"utf8"));
        if(deployment.marketplace!==process.env.V4_MAINNET_MARKETPLACE_RAW)throw Error("V4 finality deployment mismatch");
        const {runMainnetCompletedOrderFinalityOnce}=await import("./v3-mainnet-payment-finality-runner.mjs");
        const result=await runMainnetCompletedOrderFinalityOnce({scopedTokenFile:process.env.V4_MAINNET_PAYMENT_FINALITY_TOKEN_FILE,
          binary:process.env.V3_MAINNET_LITE_CLIENT_BINARY,config:process.env.V3_MAINNET_LITE_CLIENT_CONFIG,v4Deployment:deployment});
        console.log(JSON.stringify({chainVersion:"v4",...result}));
      }catch(error){console.error("V4 completed-order finality failed:",error.message);if(mode==="--once")process.exitCode=1;}
    }
    if(process.env.V4_ORACLE_PUBLISH_ENABLED==="true"){
      try{
        const token=privateToken(process.env.V4_ORACLE_OPERATOR_TOKEN_FILE);
        const market=process.env.V4_MAINNET_MARKETPLACE_RAW;
        if(!/^0:[0-9a-f]{64}$/.test(market??""))throw Error("Missing V4 oracle deployment");
        const key=process.env.V3_MAINNET_SUPABASE_ANON_KEY;
        if(!key)throw Error("Missing Supabase API key");
        const response=await fetch("https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-price-oracle",{
          method:"POST",redirect:"error",signal:AbortSignal.timeout(25000),
          headers:{apikey:key,authorization:"Bearer "+key,"x-v4-oracle-token":token,"content-type":"application/json"},
          body:"{}"});
        if(!response.ok)throw Error("Oracle service HTTP "+response.status);
        const data=await response.json();
        if(data.success!==true||data.marketplace!==market||typeof data.submitted!=="boolean")throw Error("Oracle acknowledgement mismatch");
        console.log(JSON.stringify({version:"v4",oracleSubmitted:data.submitted}));
      }catch(error){console.error("V4 oracle publication failed:",error.message);if(mode==="--once")process.exitCode=1;}
    }
    if (mode === "--once") break;
    await sleep(30000);
  } while (true);
}
