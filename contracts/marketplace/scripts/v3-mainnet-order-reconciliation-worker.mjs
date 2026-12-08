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
export async function reconcileMainnetOnce({ url, anonKey, token, cursor = null, fetcher = fetch, onObservation = null, chainVersion = "v3-mainnet" }) {
  if(!["v3-mainnet","v4-mainnet"].includes(chainVersion))throw Error("Invalid Mainnet observer version");
  const scope=chainVersion==="v4-mainnet"?{chain_version:chainVersion}:{};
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
      body: JSON.stringify({ mode: "scan", ...scope }), redirect: "error",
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
        body: JSON.stringify(atCursor === null ? { mode: "index", ...scope } : { mode: "index", end_lt: atCursor, ...scope }),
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
// Finality is opt-in for each deployment; a V3 approval cannot enable V4.
export function mainnetObserverFinalityEnabled(chainVersion,env){
  if(chainVersion==="v3-mainnet")return env.V3_MAINNET_PAYMENT_FINALITY_ENABLED === "true";
  if(chainVersion==="v4-mainnet")return env.V4_MAINNET_PAYMENT_FINALITY_ENABLED === "true";
  throw Error("Invalid Mainnet observer version");
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!["--once", "--poll"].includes(process.argv[2])) throw Error("Use --once or --poll");
  const mode = process.argv[2];
  const chainVersion=process.env.MAINNET_OBSERVER_CHAIN_VERSION??"v3-mainnet";
  if(!["v3-mainnet","v4-mainnet"].includes(chainVersion))throw Error("Invalid Mainnet observer version");
  const v4=chainVersion==="v4-mainnet";
  const cursorPath=v4?process.env.V4_MAINNET_RECONCILE_CURSOR_FILE:process.env.V3_MAINNET_RECONCILE_CURSOR_FILE;
  if(v4&&(!cursorPath||!cursorPath.startsWith("/var/lib/ton-v4-mainnet-observer/")))throw Error("V4 requires its own cursor directory");
  const cursorStore = createMainnetHistoryCursorStore(cursorPath);
  let negotiationAfter=null,adsDepositAfter=null;
  do {
    try {
      const result = await reconcileMainnetOnce({
        url: process.env.V3_MAINNET_RECONCILE_URL,
        anonKey: process.env.V3_MAINNET_SUPABASE_ANON_KEY,
        token: privateToken(v4?process.env.V4_MAINNET_RECONCILE_TOKEN_FILE:process.env.V3_MAINNET_RECONCILE_TOKEN_FILE),
        chainVersion,
        cursor: cursorStore.read(),
      });
      cursorStore.write(result.nextEndLt);
      console.log(JSON.stringify({ networkGlobalId: -239, ...result }));
      // Strictly opt-in continuation of the SAME observer poll. The release
      // switch for real customer purchases remains separate and disabled.
      // No proof file => no database finality write, not an error or approval.
      if (mainnetObserverFinalityEnabled(chainVersion,process.env)) {
        const {runMainnetPaymentFinalityOnce,runMainnetCompletedOrderFinalityOnce} =
          await import("./v3-mainnet-payment-finality-runner.mjs");
        const finality = await runMainnetPaymentFinalityOnce({
          chainVersion,
          scopedTokenFile:process.env[v4?"V4_MAINNET_PAYMENT_FINALITY_TOKEN_FILE":"V3_MAINNET_PAYMENT_FINALITY_TOKEN_FILE"],
          proofDirectory:process.env[v4?"V4_MAINNET_PAYMENT_FINALITY_PROOF_DIRECTORY":"V3_MAINNET_PAYMENT_FINALITY_PROOF_DIRECTORY"],
          binary:process.env.V3_MAINNET_LITE_CLIENT_BINARY,
          config:process.env.V3_MAINNET_LITE_CLIENT_CONFIG,
        });
        console.log(JSON.stringify(finality));
        const completed = await runMainnetCompletedOrderFinalityOnce({
          chainVersion,
          scopedTokenFile:process.env[v4?"V4_MAINNET_PAYMENT_FINALITY_TOKEN_FILE":"V3_MAINNET_PAYMENT_FINALITY_TOKEN_FILE"],
          binary:process.env.V3_MAINNET_LITE_CLIENT_BINARY,
          config:process.env.V3_MAINNET_LITE_CLIENT_CONFIG,
        });
        console.log(JSON.stringify(completed));
      }
    } catch (error) {
      console.error("Mainnet observation failed:", error.message);
      if (mode === "--once") process.exitCode = 1;
    }
    // Separate exception boundary: an unavailable negotiation lookup never
    // blocks the original NFT order observation/finality continuation.
    if(v4&&process.env.V4_NEGOTIATION_OBSERVER_ENABLED==="true"){
      try{
        const path=process.env.V4_NEGOTIATION_PROOF_TOKEN_FILE;
        if(!path?.startsWith("/etc/ton-v4-mainnet-observer/"))throw Error("Missing isolated negotiation token file");
        const {runNegotiationObserverOnce}=await import("./v4-negotiation-observer.mjs");
        const r=await runNegotiationObserverOnce({token:privateToken(path),anonKey:process.env.V3_MAINNET_SUPABASE_ANON_KEY,binary:process.env.V3_MAINNET_LITE_CLIENT_BINARY,config:process.env.V3_MAINNET_LITE_CLIENT_CONFIG,after:negotiationAfter});
        negotiationAfter=r.nextAfter;
        console.log(JSON.stringify({negotiation:r}));
      }catch{console.error("V4 negotiation observation unavailable");if(mode==="--once")process.exitCode=1;}
    }
    if(v4&&process.env.V4_ADS_DEPOSIT_OBSERVER_ENABLED==="true"){
      try{
        const path=process.env.V4_ADS_PROOF_TOKEN_FILE;
        if(!path?.startsWith("/etc/ton-v4-mainnet-observer/"))throw Error("Missing isolated Ads token file");
        const {runAdsDepositObserverOnce}=await import("./v4-ads-deposit-observer.mjs");
        const r=await runAdsDepositObserverOnce({token:privateToken(path),anonKey:process.env.V3_MAINNET_SUPABASE_ANON_KEY,binary:process.env.V3_MAINNET_LITE_CLIENT_BINARY,config:process.env.V3_MAINNET_LITE_CLIENT_CONFIG,after:adsDepositAfter});
        adsDepositAfter=r.nextAfter;console.log(JSON.stringify({adsDeposits:r}));
      }catch{console.error("V4 Ads deposit observation unavailable");if(mode==="--once")process.exitCode=1;}
    }
    if (mode === "--once") break;
    await sleep(30000);
  } while (true);
}
