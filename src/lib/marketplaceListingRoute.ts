import { Address } from "@ton/core";
import { checkedV4Addresses } from "./marketplaceV4Seller.ts";
const V3_M = "EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg";
const V3_E = "EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC";
export function listingRoute(marketplace:string,escrow:string,v4Marketplace:string|undefined,v4Escrow:string|undefined):"v3"|"v4" {
  const m=Address.parse(marketplace),e=Address.parse(escrow);
  if(m.equals(Address.parse(V3_M))&&e.equals(Address.parse(V3_E)))return "v3";
  const v4=checkedV4Addresses(v4Marketplace??"",v4Escrow??"");
  if(m.equals(Address.parse(v4.marketplace))&&e.equals(Address.parse(v4.escrow)))return "v4";
  throw Error("Unknown or mixed listing contract binding");
}
