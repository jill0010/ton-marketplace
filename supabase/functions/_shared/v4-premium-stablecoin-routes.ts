// Staged routes. Never expose an address as a payable invoice without a released observer.
export const PREMIUM_STABLECOIN_ROUTES = [
  {
    "currency": "USDT",
    "network": "ETH",
    "token_identifier": "0xdac17f958d2ee523a2206206994597c13d831ec7",
    "decimals": 6,
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  },
  {
    "currency": "USDT",
    "network": "TON",
    "token_identifier": "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs",
    "decimals": 6,
    "receiver": "UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC"
  },
  {
    "currency": "USDT",
    "network": "TRX",
    "token_identifier": "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
    "decimals": 6,
    "receiver": "TV2HKYeZLb96nBETx9szAm7xuK8cK3wTwh"
  }
] as const;
export function findPremiumStablecoinRoute(currency: unknown, network: unknown) {
 return PREMIUM_STABLECOIN_ROUTES.find(route => route.currency === currency && route.network === network);
}
