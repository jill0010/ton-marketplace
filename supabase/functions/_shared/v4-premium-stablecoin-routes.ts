// Staged routes. Never expose an address as a payable invoice without a released observer.
export const PREMIUM_STABLECOIN_ROUTES = [
  {
    "currency": "USDT",
    "network": "ETH",
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  },
  {
    "currency": "USDT",
    "network": "TON",
    "receiver": "UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC"
  },
  {
    "currency": "USDT",
    "network": "POL",
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  },
  {
    "currency": "USDT",
    "network": "BSC",
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  },
  {
    "currency": "USDT",
    "network": "TRX",
    "receiver": "TV2HKYeZLb96nBETx9szAm7xuK8cK3wTwh"
  },
  {
    "currency": "USDC",
    "network": "ETH",
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  },
  {
    "currency": "USDC",
    "network": "Base",
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  },
  {
    "currency": "USDC",
    "network": "POL",
    "receiver": "0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71"
  }
] as const;
export function findPremiumStablecoinRoute(currency: unknown, network: unknown) {
 return PREMIUM_STABLECOIN_ROUTES.find(route => route.currency === currency && route.network === network);
}
