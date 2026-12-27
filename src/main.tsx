import "./polyfills/buffer"
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import {RouteErrorBoundary} from './components/RouteErrorBoundary'
import {telegramPopupState,completeTelegramPopupCallback} from './lib/telegram-login'

const popupState=import.meta.env.MODE!=="w08-staging"&&window.location.pathname==="/telegram-login"?telegramPopupState():null;
const params=new URLSearchParams(window.location.search);
if(import.meta.env.DEV&&["localhost","127.0.0.1"].includes(window.location.hostname)&&window.location.pathname==="/private-auction-testnet"){
  void import("./pages/AuctionTestnetWallet").then(({AuctionTestnetWallet})=>createRoot(document.getElementById("root")!).render(<AuctionTestnetWallet/>));
}else if(popupState&&(params.has("code")||params.has("state")||params.has("error"))){
  // Do not mount the marketplace, wallet providers, navigation or profile page
  // in an OAuth callback popup. Verify exactly once and notify the opener.
  document.title="Telegram Authorization";
  void completeTelegramPopupCallback(popupState,params);
}else{
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <RouteErrorBoundary admin={/^\/admin(?:\/|$)/.test(window.location.pathname)}><App /></RouteErrorBoundary>
    </StrictMode>,
  )
}
