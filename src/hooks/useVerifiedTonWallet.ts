import { createContext, createElement, useContext, useCallback, useEffect, useRef, useState, type PropsWithChildren } from "react";
import { useTonAddress, useTonConnectUI } from "@tonconnect/ui-react";
import { anonymousSupabase, ensureAnonymousSession, supabase } from "../lib/supabase.ts";
import { useLanguage } from "../lib/useLanguage";
import {useMarketplaceWallet} from "./useMarketplaceWallet";
import { mayResetRestoredWallet, walletFeedback, type WalletFeedbackCode } from "../lib/wallet-feedback";

export type WalletVerification = {
  verified: boolean;
  address: string;
  network: string;
  walletVersion: string;
};

function useVerifiedTonWalletState(admin = false) {
  const ensureSession = useCallback(async()=>{if(!admin)return ensureAnonymousSession();const s=await supabase.auth.getSession();if(s.error||!s.data.session||s.data.session.user.is_anonymous!==false)throw Error("需要正式管理员账户");return s.data.session;},[admin]);
  const [tonConnectUI] = useTonConnectUI();
  const {language}=useLanguage();
  const walletAddress = useTonAddress();
  // Warm the SDK wallet list without initiating a connection or signature.
  useEffect(()=>{void tonConnectUI.getWallets().catch(()=>{})},[tonConnectUI]);

  const [connecting, setConnecting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [walletVerification, setWalletVerification] = useState<
    WalletVerification | null
  >(null);
  const [notice,setNotice]=useState<{code:WalletFeedbackCode;adminText:string;version?:string}>({code:"none",adminText:""});
  const setProofMessage=useCallback((adminText:string,code:WalletFeedbackCode="none",version?:string)=>setNotice({code,adminText,version}),[]);
  const proofMessage=admin?notice.adminText:walletFeedback(notice.code,language,notice.version);

  const pendingProofRef = useRef(false);
  const pendingNonceRef = useRef<string | null>(null);
  const pendingUntilRef = useRef(0);
  const modalCancelledRef = useRef(false);
  const verificationInProgressRef = useRef(false);
  const verificationWalletRef = useRef<string | null>(null);
  const restoreRequestRef = useRef(0);
  const walletSessionRef = useRef(0);
  const connectAttemptRef = useRef(0);
  const connectingRef = useRef(false);
  const disconnectingRef = useRef(false);
  const reconnectingRef = useRef(false);

  // TON logout never signs out the shared Supabase actor or Telegram identity.
  // Invalidate all in-flight wallet-only requests before awaiting the bridge.
  const clearWalletState = useCallback((preserveConnect = false, clearConnectParameters = true) => {
    walletSessionRef.current += 1;
    restoreRequestRef.current += 1;
    if (!preserveConnect) {
      connectAttemptRef.current += 1;
      connectingRef.current = false;
      setConnecting(false);
    }
    pendingProofRef.current = false;
    pendingNonceRef.current = null;
    pendingUntilRef.current = 0;
    modalCancelledRef.current = false;
    verificationInProgressRef.current = false;
    verificationWalletRef.current = null;
    setWalletVerification(null);
    setVerifying(false);
    setRestoring(false);
    setProofMessage("");
    if (clearConnectParameters) tonConnectUI.setConnectRequestParameters(null);
  },[tonConnectUI,setProofMessage]);

  const disconnectWallet=useCallback(async()=>{
    if (disconnectingRef.current) return;
    disconnectingRef.current = true;
    reconnectingRef.current = false;
    clearWalletState();
    try {
      if (tonConnectUI.connected) await tonConnectUI.disconnect();
    } finally {
      disconnectingRef.current = false;
    }
  },[clearWalletState,tonConnectUI]);

  // Restore the server-verified wallet status.
  useEffect(() => {
    let active = true;
    const requestId = ++restoreRequestRef.current;
    const sessionId = walletSessionRef.current;
    const restoredAddress=tonConnectUI.wallet?.account.address;
    const restoredNetwork=tonConnectUI.wallet?.account.chain;
    async function resetFailedRestore(){
      if(!active||requestId!==restoreRequestRef.current||sessionId!==walletSessionRef.current)return;
      // Never disconnect a newer wallet or interrupt an explicit scan.
      const current=tonConnectUI.wallet;
      if(!mayResetRestoredWallet({admin,requestCurrent:active&&requestId===restoreRequestRef.current&&sessionId===walletSessionRef.current,scanPending:connectingRef.current||pendingProofRef.current||verificationInProgressRef.current,restoredAddress,restoredNetwork,currentAddress:current?.account.address,currentNetwork:current?.account.chain}))return;
      try{await disconnectWallet()}catch{/* local identity already invalidated; a new Connect TON click may retry */}
    }

    async function restoreWalletVerification() {
      if (!walletAddress) {
        setRestoring(false);
        setWalletVerification(null);
        setProofMessage("");
        return;
      }

      if (
        disconnectingRef.current || connectingRef.current || pendingProofRef.current ||
        verificationInProgressRef.current
      ) {
        return;
      }

      setRestoring(true);
      setWalletVerification(null);
      setProofMessage("正在恢复钱包身份验证状态……","restoring");

      try {
        await ensureSession();

        if (
          !active ||
          requestId !== restoreRequestRef.current ||
          sessionId !== walletSessionRef.current
        ) {
          return;
        }

        const currentWallet = tonConnectUI.wallet;
        const currentAddress = currentWallet?.account.address;
        const currentNetwork = currentWallet?.account.chain;

        if (!currentWallet || !currentAddress) {
          throw new Error("钱包连接状态尚未准备完成，请稍后重试。");
        }

        if (currentNetwork !== "-239") {
          throw new Error("当前钱包不在 TON 主网，请切换至 TON 主网。");
        }

        const { data, error } = await (admin ? supabase.rpc("v4_ops_wallet_status") : anonymousSupabase.functions.invoke("ton-proof-status",{body:{}}));

        if (error) {
          throw new Error(error.message || "钱包验证状态查询失败");
        }

        if (
          !active ||
          requestId !== restoreRequestRef.current ||
          sessionId !== walletSessionRef.current
        ) {
          return;
        }

        if (data?.success !== true) {
          throw new Error(
            typeof data?.error === "string"
              ? data.error
              : "服务器未能确认钱包验证状态",
          );
        }

        if (data.verified !== true) {
          setWalletVerification(null);
          if(!admin){await resetFailedRestore();return;}
          setProofMessage("当前会话没有已验证的钱包记录，请重新完成 TON Proof 验证。","required");
          return;
        }

        if (
          typeof data.address !== "string" ||
          data.network !== "-239" ||
          typeof data.walletVersion !== "string"
        ) {
          throw new Error("服务器返回的钱包记录格式无效");
        }

        const latestWallet = tonConnectUI.wallet;

        if (
          !latestWallet ||
          latestWallet.account.chain !== "-239" ||
          latestWallet.account.address !== data.address ||
          currentAddress !== data.address
        ) {
          throw new Error(
            "当前连接的钱包与服务器已验证的钱包不一致，请重新验证。",
          );
        }

        setWalletVerification({
          verified: true,
          address: data.address,
          network: data.network,
          walletVersion: data.walletVersion,
        });

        setProofMessage(
          `钱包身份验证已恢复 · ${data.walletVersion}`,"verified",data.walletVersion,
        );
      } catch (error) {
        if (
          !active ||
          requestId !== restoreRequestRef.current ||
          sessionId !== walletSessionRef.current
        ) {
          return;
        }

        setWalletVerification(null);

        const message = error instanceof Error
          ? error.message
          : "未知验证状态查询错误";

        console.error(
          "TON wallet verification restoration failed:",
          message,
        );

        if(!admin){await resetFailedRestore();return;}
        setProofMessage(`无法恢复钱包验证状态：${message}`,"required");
      } finally {
        if (active && requestId === restoreRequestRef.current && sessionId === walletSessionRef.current) {
          setRestoring(false);
        }
      }
    }

    void restoreWalletVerification();

    return () => {
      active = false;
    };
  }, [walletAddress, tonConnectUI, admin, ensureSession, disconnectWallet, setProofMessage]);

  // Listen for TON Connect and verify the TON Proof.
  useEffect(() => {
    let active = true;

    const observe = async (wallet: typeof tonConnectUI.wallet) => {
        if (!active) return;

        if (!wallet) {
          // An initial/restoring null callback is not a disconnect of a pending request.
          if (!disconnectingRef.current && (connectingRef.current || pendingProofRef.current) && !verificationInProgressRef.current) return;
          // This listener also exists on administrator login pages. An idle
          // marketplace listener must not erase another flow's TON Proof nonce.
          const ownsRequest = pendingProofRef.current || connectingRef.current || reconnectingRef.current || disconnectingRef.current;
          clearWalletState(reconnectingRef.current && !disconnectingRef.current, ownsRequest);
          return;
        }

        if (disconnectingRef.current) return;

        if (verificationInProgressRef.current) {
          const currentVerificationWallet = verificationWalletRef.current;
          const incomingWallet = wallet.account.address + ":" +
            wallet.account.chain;

          if (currentVerificationWallet === incomingWallet) {
            return;
          }

          walletSessionRef.current += 1;
          verificationInProgressRef.current = false;
          verificationWalletRef.current = null;
          pendingProofRef.current = false;
          setVerifying(false);
          setWalletVerification(null);
          setProofMessage(
            "验证期间检测到钱包或网络切换，请断开钱包后重新连接并验证。","changed",
          );
          return;
        }

        if (!pendingProofRef.current) return;

        const tonProof = wallet.connectItems?.tonProof;

        // Wallet restoration may report an account before its signed proof.
        if (!tonProof) return;

        if (!("proof" in tonProof)) {
          pendingProofRef.current = false;
          setWalletVerification(null);
          setProofMessage(
            "当前钱包不支持所需的 TON Proof 验证，请尝试其他标准 TON 钱包。","unsupported",
          );
          return;
        }

        const proof = tonProof.proof;
        if (proof.payload !== pendingNonceRef.current || Date.now() >= pendingUntilRef.current) return;
        const account = wallet.account;

        if (!account.walletStateInit) {
          pendingProofRef.current = false;
          setWalletVerification(null);
          setProofMessage(
            "钱包未提供 StateInit，无法完成钱包身份验证。","failed",
          );
          return;
        }

        if (account.chain !== "-239") {
          pendingProofRef.current = false;
          setWalletVerification(null);
          setProofMessage(
            "当前钱包不在 TON 主网，请切换至 TON 主网后重新验证。","network",
          );
          return;
        }

        const sessionId = ++walletSessionRef.current;
        restoreRequestRef.current += 1;

        verificationWalletRef.current = account.address + ":" + account.chain;
        verificationInProgressRef.current = true;
        setRestoring(false);
        setVerifying(true);
        setProofMessage("");
        tonConnectUI.closeModal();

        try {
          await ensureSession();

          if (!active || sessionId !== walletSessionRef.current) return;

          const { data, error } = await (admin ? supabase : anonymousSupabase).functions.invoke(
            admin ? "v4-ops-wallet-verify" : "ton-proof-verify",
            {
              body: {
                address: account.address,
                network: account.chain,
                public_key: account.publicKey,
                proof: {
                  ...proof,
                  state_init: account.walletStateInit,
                },
              },
            },
          );

          if (error) {
            if(admin&&"context" in error&&error.context instanceof Response){
              let reason="";
              try{reason=(await error.context.clone().json())?.error??""}catch{/* generic fallback */}
              const messages:Record<string,string>={
                ADMIN_PROOF_CHALLENGE_INVALID:"钱包挑战已过期或会话失效，请重新验证。",
                ADMIN_WALLET_NOT_AUTHORIZED_OR_PROOF_EXPIRED:"当前钱包未获授权、邀请已过期或钱包挑战失效，请核对邀请和钱包地址。",
                ADMIN_WALLET_PROOF_FAILED:"钱包签名核验失败，请重新连接并签名。"
              };
              throw Error(messages[reason]??"管理员钱包验证失败，请重新验证或检查授权。");
            }
            throw new Error(error.message || "钱包验证请求失败");
          }

          if (
            data?.success !== true ||
            data?.verified !== true ||
            data?.network !== "-239" ||
            typeof data?.address !== "string" ||
            typeof data?.walletVersion !== "string"
          ) {
            throw new Error(
              typeof data?.error === "string"
                ? data.error
                : "服务器未确认钱包身份",
            );
          }

          if (!active || sessionId !== walletSessionRef.current) return;

          const latestWallet = tonConnectUI.wallet;

          if (
            !latestWallet ||
            latestWallet.account.address !== account.address ||
            latestWallet.account.chain !== "-239" ||
            data.address !== account.address
          ) {
            throw new Error(
              "验证期间钱包连接发生变化，请重新验证。",
            );
          }

          setWalletVerification({
            verified: true,
            address: data.address,
            network: data.network,
            walletVersion: data.walletVersion,
          });

          setProofMessage(
            `钱包身份验证成功 · ${data.walletVersion}`,"verified",data.walletVersion,
          );
        } catch (error) {
          if (!active || sessionId !== walletSessionRef.current) return;

          setWalletVerification(null);

          const message = error instanceof Error
            ? error.message
            : "未知验证错误";

          console.error("TON Proof verification failed:", message);

          setProofMessage(`钱包身份验证失败：${message}`,"failed");
        } finally {
          if (sessionId === walletSessionRef.current) {
            pendingProofRef.current = false;
            pendingNonceRef.current = null;
            pendingUntilRef.current = 0;
            tonConnectUI.setConnectRequestParameters(null);
            verificationInProgressRef.current = false;
            verificationWalletRef.current = null;

            if (active) {
              setVerifying(false);
            }
          }
        }
      };
    const unsubscribe = tonConnectUI.onStatusChange(wallet => void observe(wallet));
    // A delayed bridge callback or restored SDK snapshot must use the same nonce.
    // No extra server request is sent while verification is already running.
    const check = () => {
      if (!active || !pendingProofRef.current || verificationInProgressRef.current) return;
      if (Date.now() >= pendingUntilRef.current) {
        const silent = modalCancelledRef.current && !tonConnectUI.connected;
        clearWalletState();
        if (!silent) setProofMessage("钱包签名等待超时，请重新扫码。","timeout");
        return;
      }
      void observe(tonConnectUI.wallet);
    };
    const timer = window.setInterval(check, 500);
    window.addEventListener("focus", check);
    void tonConnectUI.connectionRestored.then(check).catch(() => {});
    return () => {
      active = false;
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [tonConnectUI, admin, ensureSession, clearWalletState, setProofMessage]);

  // Closing the QR is not proof that the remote wallet rejected the request.
  // Allow late matching responses until timeout, or invalidate on a new scan.
  useEffect(() => {
    const unsubscribe = tonConnectUI.onModalStateChange((state) => {
      if (
        state.status !== "closed" ||
        state.closeReason !== "action-cancelled"
      ) {
        return;
      }

      if (
        !pendingProofRef.current ||
        verificationInProgressRef.current ||
        tonConnectUI.connected
      ) {
        return;
      }

      modalCancelledRef.current = true;
      setProofMessage("");
    });

    return () => {
      unsubscribe();
    };
  }, [tonConnectUI,setProofMessage]);
  // Request a one-time challenge and open the wallet connection modal.
  async function connectAndVerifyWallet(forceFreshProof = false) {
    if (disconnectingRef.current || connectingRef.current || verificationInProgressRef.current || connecting || verifying || restoring || (isWalletVerified && !forceFreshProof)) return;

    const attempt = ++connectAttemptRef.current;
    const current = () => attempt === connectAttemptRef.current && !disconnectingRef.current;
    connectingRef.current = true;
    setConnecting(true);
    setWalletVerification(null);
    setProofMessage("正在准备钱包身份验证……","preparing");

    pendingProofRef.current = false;
    pendingNonceRef.current = null;
    pendingUntilRef.current = 0;
    modalCancelledRef.current = false;
    walletSessionRef.current += 1;
    restoreRequestRef.current += 1;
    verificationInProgressRef.current = false;
    verificationWalletRef.current = null;

    try {
      await tonConnectUI.connectionRestored;
      if (!current()) return;
      if (tonConnectUI.connected) {
        setProofMessage("正在断开当前钱包，准备重新进行 TON Proof 验证……","preparing");
        reconnectingRef.current = true;
        try { await tonConnectUI.disconnect(); }
        finally { reconnectingRef.current = false; }
      }
      if (!current()) return;

      await ensureSession();
      if (!current()) return;

      tonConnectUI.setConnectionNetwork("-239");

      tonConnectUI.setConnectRequestParameters({
        state: "loading",
      });

      const { data, error } = await (admin ? supabase.rpc("v4_ops_wallet_challenge") : anonymousSupabase.functions.invoke("ton-proof-challenge",{body:{}}));
      if (!current()) return;

      if (error) {
        throw new Error(error.message || "挑战值申请失败");
      }

      if (
        data?.success !== true ||
        typeof data?.payload !== "string" ||
        !/^[0-9a-f]{64}$/.test(data.payload)
      ) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "服务器返回的挑战值无效",
        );
      }

      tonConnectUI.setConnectRequestParameters({
        state: "ready",
        value: {
          tonProof: data.payload,
        },
      });

      pendingNonceRef.current = data.payload;
      pendingUntilRef.current = Date.now() + 90000;
      pendingProofRef.current = true;
      setProofMessage("");

      await tonConnectUI.openModal();
    } catch (error) {
      if (!current()) return;
      pendingProofRef.current = false;
      pendingNonceRef.current = null;
      pendingUntilRef.current = 0;
      tonConnectUI.setConnectRequestParameters(null);

      const message = error instanceof Error ? error.message : "未知错误";

      console.error("TON wallet connection failed:", message);

      setProofMessage(`无法发起钱包验证：${message}`,"failed");
    } finally {
      if (attempt === connectAttemptRef.current) {
        connectingRef.current = false;
        setConnecting(false);
      }
    }
  }

  const isWalletVerified = walletVerification?.verified === true &&
    walletVerification.network === "-239" &&
    walletVerification.address ===
      tonConnectUI.wallet?.account.address &&
    tonConnectUI.wallet?.account.chain === "-239";

  return {
    walletAddress,
    connecting,
    verifying: verifying || restoring,
    walletVerification,
    proofMessage,
    isWalletVerified,
    connectAndVerifyWallet,
    disconnectWallet,
  };
}

// A single proof state and TON Connect listener for all routes. The server
// session remains authoritative; never trust a browser-only verified flag.
const VerifiedTonWalletContext = createContext<ReturnType<typeof useVerifiedTonWalletState> | null>(null);

function LegacyWalletProvider({children}:PropsWithChildren){
  const value=useVerifiedTonWalletState();
  return createElement(VerifiedTonWalletContext.Provider,{value},children);
}
function MarketplaceWalletProvider({children}:PropsWithChildren){
  const value=useMarketplaceWallet();
  return createElement(VerifiedTonWalletContext.Provider,{value},children);
}
export function VerifiedTonWalletProvider({children,legacy=false}:PropsWithChildren<{legacy?:boolean}>){
  return createElement(legacy?LegacyWalletProvider:MarketplaceWalletProvider,null,children);
}

export function useVerifiedTonWallet() {
  const value = useContext(VerifiedTonWalletContext);
  if (!value) throw new Error("VerifiedTonWalletProvider is required");
  return value;
}

// Dedicated administrator proof uses the formal Auth session and isolated RPCs.
export function useAdminVerifiedTonWallet(){return useVerifiedTonWalletState(true);}
