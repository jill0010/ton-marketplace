import { Address, beginCell } from "@ton/core"
export const PREMIUM_TON_USDT_MASTER = "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs"
export const PREMIUM_TON_USDT_RECEIVER = "UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC"
export function premiumTonUsdtTransaction(invoice: {
  orderId: string; currency: string; network: string; paymentAddress: string; tokenIdentifier: string;
  amount: string; expiresAt: string; tonWallet: string; buyerWallet: string
}, sender: string, baseUsd: number, now = Date.now()) {
  const owner = Address.parse(sender)
  if (invoice.currency !== "USDT" || invoice.network !== "TON" ||
      !Address.parse(invoice.tokenIdentifier).equals(Address.parse(PREMIUM_TON_USDT_MASTER)) ||
      !Address.parse(invoice.paymentAddress).equals(Address.parse(PREMIUM_TON_USDT_RECEIVER)) ||
      !Address.parse(invoice.buyerWallet).equals(owner) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invoice.orderId) ||
      !/^\d+\.\d{6}$/.test(invoice.amount)) throw Error("Invalid USDT-TON payment binding")
  const amount = BigInt(invoice.amount.replace(".", ""))
  const base = Math.round(baseUsd * 1_000_000)
  if (!Number.isSafeInteger(base) || base <= 0 || amount < BigInt(base) || amount > BigInt(base) + 9999n)
    throw Error("USDT invoice price changed; do not pay")
  const validUntil = Math.min(Math.floor(now/1000)+300, Math.floor(Date.parse(invoice.expiresAt)/1000)-10)
  if (!Number.isSafeInteger(validUntil) || validUntil <= Math.floor(now/1000)+15) throw Error("Payment invoice expired")
  const jettonWallet = Address.parse(invoice.tonWallet)
  if (jettonWallet.equals(owner) || jettonWallet.equals(Address.parse(invoice.paymentAddress)) ||
      jettonWallet.equals(Address.parse(invoice.tokenIdentifier))) throw Error("Invalid sender Jetton wallet")
  const payload = beginCell().storeUint(0x0f8a7ea5,32)
    .storeUint(BigInt("0x"+invoice.orderId.replace(/-/g,"").slice(0,16)),64)
    .storeCoins(amount).storeAddress(Address.parse(invoice.paymentAddress)).storeAddress(owner)
    .storeBit(false).storeCoins(1n).storeBit(true)
    .storeRef(beginCell().storeUint(0,32).storeStringTail(invoice.orderId).endCell())
    .endCell().toBoc().toString("base64")
  return { validUntil, network: "-239" as const, from: sender,
    messages: [{ address: jettonWallet.toString({bounceable:true}), amount: "100000000", payload }] }
}
