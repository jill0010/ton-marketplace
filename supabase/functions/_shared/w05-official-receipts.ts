// Dormant server-only query builders. The caller owns the authenticated transaction.
// Never forward arbitrary client SQL, JWT claims, order ids or prices to these functions.
import { Address } from "@ton/core";
import { normalizeTonAddress } from "./ton-address.ts";
import { parseTonToNanotons } from "./ton-amount.ts";
import { OFFICIAL_KINDS } from "./w04-official-product-domain.mjs";

function version(value: number, initial: boolean) {
  if (!Number.isSafeInteger(value) || value < (initial ? 0 : 1)) throw Error("W05_INVALID_VERSION");
  return String(value);
}

export function configureOfficialReceipt(expected: number, wallet: string, feePercent?: string) {
  if (typeof wallet !== "string" || !/^(?:0:[a-fA-F0-9]{64}|[a-zA-Z0-9_+/-]{48})$/.test(wallet)) {
    throw Error("W05_INVALID_WALLET");
  }
  if (!wallet.startsWith("0:") && Address.parseFriendly(wallet).isTestOnly) throw Error("W05_NETWORK");
  const raw = normalizeTonAddress(wallet);
  if (!/^0:[0-9a-f]{64}$/.test(raw) || /^0:0{64}$/.test(raw)) throw Error("W05_INVALID_WALLET");
  let bps: number | null = null;
  if (feePercent !== undefined) {
    if (typeof feePercent !== "string" || !/^(?:[0-4](?:\.\d{1,2})?|5(?:\.0{1,2})?)$/.test(feePercent)) {
      throw Error("W05_INVALID_PERCENT");
    }
    const [whole, fraction = ""] = feePercent.split(".");
    bps = Number(whole) * 100 + Number(fraction.padEnd(2,"0"));
  }
  return {
    text: "SELECT w05_private.configure($1::bigint,$2::text,$3::integer) AS version",
    values: [version(expected,true), raw, bps],
  };
}

// W07 supplies a trusted, already authorized official order and final GRAM amount.
// This mapping neither validates asset ownership nor enables checkout (including Bot).
export function freezeOfficialReceipt(orderId: string, kind: string, expected: number, grossGram: string) {
  if (!OFFICIAL_KINDS.includes(kind) || typeof orderId !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(orderId)) throw Error("W05_INVALID_ORDER");
  return {
    text: "SELECT order_id,config_version::text,wallet_raw,fee_bps,gross_nano::text,fee_nano::text,net_nano::text FROM w05_private.freeze_receipt($1::uuid,$2::bigint,$3::text)",
    values: [orderId,version(expected,false),parseTonToNanotons(grossGram).toString()],
  };
}
