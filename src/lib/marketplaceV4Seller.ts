import { Address, beginCell, toNano } from "@ton/core";

export type SellerListingV4 = {
  product_id: string;
  query_id: string;
  nft_item: string;
  seller: string;
  price_nano: string;
  product_status: number;
  escrow_id: string;
  escrow_status: number | null;
  has_order: boolean;
};

export type SellerActionV4 = "price" | "cancel" | "withdraw" | "recover";

const OLD_MARKET = Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg");
const OLD_ESCROW = Address.parse("EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC");
const MAX_U64 = (1n << 64n) - 1n;

function id(value: string): bigint {
  if (!/^[1-9][0-9]{0,19}$/.test(value)) throw new Error("Invalid listing ID");
  const n = BigInt(value);
  if (n > MAX_U64) throw new Error("Invalid listing ID");
  return n;
}

export function checkedV4Addresses(marketplace: string, escrow: string) {
  const m = Address.parse(marketplace), e = Address.parse(escrow);
  if (m.workChain !== 0 || e.workChain !== 0 || m.equals(e) ||
      [m, e].some(a => a.equals(OLD_MARKET) || a.equals(OLD_ESCROW))) throw new Error("Invalid V4 replacement binding");
  return { marketplace: m.toRawString(), escrow: e.toRawString() };
}

export function availableSellerActions(row: SellerListingV4): SellerActionV4[] {
  const p = row.product_status, e = row.escrow_status;
  if (row.has_order !== false) return [];
  if (p === 1 && e === 0) return ["price", "cancel"];
  if (p === 1 && e === 1) return ["cancel"];
  if (p === 2 && e === 1) return ["price", "withdraw"];
  if (p === 7 && (e === 0 || e === 1 || e === 6 || e === 7 || e === 8)) return ["cancel"];
  if (p === 6 && e === 1) return ["withdraw"];
  if (p === 5 && e === 7) return ["recover"];
  return [];
}

export function prepareV4SellerAction(input: {
  marketplace: string; escrow: string; wallet: string; chain: string;
  listing: SellerListingV4; action: SellerActionV4; newPrice?: string; recoveryQuery?: bigint;
}) {
  const binding = checkedV4Addresses(input.marketplace, input.escrow);
  const row = input.listing;
  const seller = Address.parse(input.wallet);
  if (input.chain !== "-239" || seller.workChain !== 0 || !seller.equals(Address.parse(row.seller)) ||
      !availableSellerActions(row).includes(input.action)) throw new Error("Seller or listing state does not permit this action");
  const product = id(row.product_id);
  id(row.query_id);
  const escrowId = id(row.escrow_id);
  if (!/^[1-9][0-9]{0,36}$/.test(row.price_nano)) throw new Error("Invalid chain price");
  const oldPrice = BigInt(row.price_nano);
  if (oldPrice >= (1n << 120n)) throw new Error("Invalid chain price");
  let target = binding.marketplace;
  let amount = toNano("0.2");
  const b = beginCell();
  switch (input.action) {
    case "price": {
      if (typeof input.newPrice !== "string" || !/^\d+(\.\d{1,9})?$/.test(input.newPrice)) throw new Error("Invalid sale price");
      const price = toNano(input.newPrice);
      if (price <= 0n || price > toNano("1000000000") || price === oldPrice) throw new Error("Invalid or unchanged sale price");
      b.storeUint(0x71b00201, 32).storeUint(product, 64).storeCoins(oldPrice).storeCoins(price);
      amount = toNano("0.05");
      break;
    }
    case "cancel": b.storeUint(0x71b00202, 32).storeUint(product, 64); break;
    case "withdraw": b.storeUint(0x71b00012, 32).storeUint(product, 64); break;
    case "recover": {
      const q = input.recoveryQuery;
      if (q === undefined || q < (1n << 63n) || q > MAX_U64) throw new Error("Invalid recovery query");
      target = binding.escrow;
      b.storeUint(0x71b00205, 32).storeUint(escrowId, 64).storeUint(q, 64);
      break;
    }
  }
  return { address: Address.parse(target).toString({bounceable: true, testOnly: false}),
    amount: amount.toString(), payload: b.endCell().toBoc().toString("base64") };
}

export function newV4RecoveryQuery(): bigint {
  const random = new Uint32Array(2);
  crypto.getRandomValues(random);
  return (1n << 63n) | (BigInt(random[0] & 0x7fffffff) << 32n) | BigInt(random[1]);
}
