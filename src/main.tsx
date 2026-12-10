import "./polyfills/buffer"
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import {telegramPopupState,completeTelegramPopupCallback} from './lib/telegram-login'

const popupState=window.location.pathname==="/telegram-login"?telegramPopupState():null;
const params=new URLSearchParams(window.location.search);
if(popupState&&(params.has("code")||params.has("state")||params.has("error"))){
  // Do not mount the marketplace, wallet providers, navigation or profile page
  // in an OAuth callback popup. Verify exactly once and notify the opener.
  document.title="Telegram Authorization";
  void completeTelegramPopupCallback(popupState,params);
}else{
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
