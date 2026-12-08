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
    "network": "POL",
    "token_identifier": "0xc2132d05d31c914a87c6611c10748aeb04b58e8f",
    "decimals": 6,
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  },
  {
    "currency": "USDT",
    "network": "BSC",
    "token_identifier": "0x55d398326f99059ff775485246999027b3197955",
    "decimals": 18,
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  },
  {
    "currency": "USDT",
    "network": "TRX",
    "token_identifier": "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
    "decimals": 6,
    "receiver": "TV2HKYeZLb96nBETx9szAm7xuK8cK3wTwh"
  },
  {
    "currency": "USDC",
    "network": "ETH",
    "token_identifier": "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
    "decimals": 6,
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  },
  {
    "currency": "USDC",
    "network": "Base",
    "token_identifier": "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
    "decimals": 6,
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  },
  {
    "currency": "USDC",
    "network": "POL",
    "token_identifier": "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
    "decimals": 6,
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  }
] as const;
export function findPremiumStablecoinRoute(currency: unknown, network: unknown) {
 return PREMIUM_STABLECOIN_ROUTES.find(route => route.currency === currency && route.network === network);
}
