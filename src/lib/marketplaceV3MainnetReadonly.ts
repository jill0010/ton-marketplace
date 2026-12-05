import { Address, Cell } from "@ton/core";
import { Buffer } from "buffer";
import { supabase } from "./supabase";

/**
 * Read-only Mainnet order observation. A getter is neither proof of a
 * finalized payment nor an authorization to submit a wallet transaction.
 */
type MainnetMethod = "orderIdForProductV2" | "productStatusV2" | "marketplaceReserveStatusV3" | "marketplaceReserveVaultV3";

type GetterResponse = {
  contractAddress: Address;
  observedAt: number;
  stack: unknown[];
};

const UINT64_MAX = 0xffff_ffff_ffff_ffffn;

function parseUint64(value: unknown, nullable: boolean): bigint | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Mainnet order getter");
  const entry = value as { type?: unknown; value?: unknown };
  if (nullable && (entry.type === "null" ||
      (entry.type === "list" && Array.isArray(entry.value) && entry.value.length === 0))) return null;
  if (entry.type !== "num" || typeof entry.value !== "string" ||
      !(/^(0|[1-9][0-9]*)$/.test(entry.value) || /^0x[0-9a-fA-F]+$/.test(entry.value))) {
    throw new Error("Invalid Mainnet order number");
  }
  const parsed = BigInt(entry.value);
  if (parsed > UINT64_MAX) throw new Error("Mainnet order getter overflow");
  return parsed;
}

async function readGetter(method: MainnetMethod, id: bigint): Promise<GetterResponse> {
  if (id <= 0n || id > UINT64_MAX) throw new Error("Invalid Mainnet product or order ID");
  const field = method === "marketplaceReserveStatusV3" || method === "marketplaceReserveVaultV3" ? "order_id" : "product_id";
  const { data, error } = await supabase.functions.invoke("marketplace-v3-mainnet-readonly", {
    body: { method, [field]: id.toString(10) },
  });
  if (error || !data || data.success !== true || data.network !== "mainnet" ||
      data.method !== method || data.verified_purchase_eligibility !== false ||
      data[field] !== id.toString(10) ||
      data[field === "product_id" ? "order_id" : "product_id"] !== null ||
      data.nft_item_address !== null ||
      typeof data.contract_address !== "string" || !Array.isArray(data.stack) ||
      data.stack.length !== 1 || typeof data.observed_at !== "string") {
    throw new Error("Mainnet V3 order RPC is unavailable or returned an invalid response");
  }
  const contractAddress = Address.parse(data.contract_address);
  const observedAt = Date.parse(data.observed_at);
  if (contractAddress.workChain !== 0 || !Number.isFinite(observedAt) ||
      observedAt > Date.now() + 5000 || Date.now() - observedAt > 15000) {
    throw new Error("Invalid or stale Mainnet V3 observation");
  }
  return { contractAddress, observedAt, stack: data.stack };
}

export function decodeV3MainnetOrderVaultStack(entry: unknown): string {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw new Error("Invalid Mainnet order Vault response");
  }
  const value = entry as {type?: unknown; value?: unknown};
  if (!["slice","cell"].includes(String(value.type))) {
    throw new Error("Mainnet order does not have a bound Vault");
  }
  if (typeof value.value !== "string" ||
      value.value.length < 16 || value.value.length > 4096 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value.value)) {
    throw new Error("Invalid Mainnet Vault address BOC");
  }
  const roots = Cell.fromBoc(Buffer.from(value.value, "base64"));
  if (roots.length !== 1) throw new Error("Invalid Mainnet Vault BOC root count");
  const slice = roots[0].beginParse();
  const address = slice.loadAddress();
  if (!address || address.workChain !== 0 ||
      slice.remainingBits !== 0 || slice.remainingRefs !== 0) {
    throw new Error("Invalid Mainnet order Vault address");
  }
  return address.toRawString().toLowerCase();
}

export type V3MainnetOrderObservation = Readonly<{
  marketplaceAddress: string;
  productId: bigint;
  orderId: bigint | null;
  productStatus: bigint | null;
  reserveStatus: bigint | null;
  vaultAddress: string | null;
  observedAt: string;
  paymentVerified: false;
  purchaseAuthorized: false;
}>;

export async function readV3MainnetProductOrder(
  productId: bigint,
  expectedMarketplaceAddress: string,
): Promise<V3MainnetOrderObservation> {
  const expected = Address.parse(expectedMarketplaceAddress);
  if (expected.workChain !== 0) throw new Error("Invalid Mainnet Marketplace binding");
  const [order, status] = await Promise.all([
    readGetter("orderIdForProductV2", productId),
    readGetter("productStatusV2", productId),
  ]);
  if (!order.contractAddress.equals(expected) || !status.contractAddress.equals(expected)) {
    throw new Error("Configured Mainnet Marketplace does not match product binding");
  }
  const orderId = parseUint64(order.stack[0], true);
  const productStatus = parseUint64(status.stack[0], true);
  if (orderId === 0n) throw new Error("Invalid Mainnet order ID");
  const [reserve, vault] = orderId === null
    ? [null, null] as const
    : await Promise.all([
      readGetter("marketplaceReserveStatusV3", orderId),
      readGetter("marketplaceReserveVaultV3", orderId),
    ]);
  if ((reserve && !reserve.contractAddress.equals(expected)) ||
      (vault && !vault.contractAddress.equals(expected))) {
    throw new Error("Mainnet reserve status contract mismatch");
  }
  const observations = [order.observedAt, status.observedAt,
    ...(reserve ? [reserve.observedAt] : []), ...(vault ? [vault.observedAt] : [])];
  if (Date.now() - Math.min(...observations) > 15000 ||
      Math.max(...observations) - Math.min(...observations) > 5000) {
    throw new Error("Mainnet order changed during read; retry the query");
  }
  return {
    marketplaceAddress: expected.toRawString(),
    productId,
    orderId,
    productStatus,
    reserveStatus: reserve ? parseUint64(reserve.stack[0], false) : null,
    vaultAddress: vault ? decodeV3MainnetOrderVaultStack(vault.stack[0]) : null,
    observedAt: new Date(Math.min(...observations)).toISOString(),
    paymentVerified: false,
    purchaseAuthorized: false,
  };
}
