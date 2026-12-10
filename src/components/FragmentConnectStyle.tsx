export const connectBase = "inline-flex h-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-bold text-white transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0d12] disabled:cursor-not-allowed disabled:opacity-60"
export const telegramConnect = connectBase + " bg-[#2a343e] hover:bg-[#424f5f] active:bg-[#4b596a]"
export const tonConnect = connectBase + " bg-[#4689d4] hover:bg-[#5598e5] active:bg-[#397bc5]"
export const connectedWallet = connectBase + " bg-[#2a343e] hover:bg-[#424f5f] active:bg-[#4b596a]"
export function TelegramConnectIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 fill-current" aria-hidden="true">
      <path d="M21.7 3.4a1 1 0 0 0-1-.1L2.8 10.2c-1.1.4-1.1 1.1-.2 1.4l4.6 1.4 10.6-6.7c.5-.3.9-.1.5.3l-8.6 7.8-.3 4.6c.4 0 .6-.2.8-.4l2.2-2.1 4.6 3.4c.8.4 1.4.2 1.6-.8l3.1-14.5c.1-.5.1-.9 0-1.2Z"/>
    </svg>
  )
}
