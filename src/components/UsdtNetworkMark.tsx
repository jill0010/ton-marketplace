// Original composite SVG assets supplied for each retained payment network.
export function UsdtNetworkMark({ network, className = "h-5 w-5 shrink-0" }: { network?: string; className?: string }) {
  const src = network === "TON" ? "/usdt-ton-logo.svg" : network === "TRX" ? "/usdt-trx-logo.svg" : "/usdt-logo.svg?v=diamond-2"
  return <img src={src} alt="" aria-hidden="true" draggable={false} className={className + " object-contain"} />
}
