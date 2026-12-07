import { useEffect, useRef, useState } from "react";
import { useTonConnectUI } from "@tonconnect/ui-react";
import { Address } from "@ton/core";
import {
  buildPublishProductV2Payload,
  buildNftEscrowTransferPayload,
  MARKETPLACE_V2_NFT_TRANSFER_MESSAGE_VALUE,
  MARKETPLACE_V2_LISTING_MESSAGE_VALUE,
  MarketplaceV2AssetKind,
} from "../lib/marketplaceV2.ts";
import { anonymousSupabase, ensureAnonymousSession } from "../lib/supabase.ts";
import { useLanguage } from "../lib/useLanguage.ts"
import { useVerifiedTonWallet } from "./useVerifiedTonWallet.ts";
import { listingRoute } from "../lib/marketplaceListingRoute.ts";
import {buildPublishProductV4Payload,type V4SaleTerms} from "../lib/marketplaceV4SaleTerms.ts";

function route(m:string,e:string) {
  return listingRoute(m,e,import.meta.env.VITE_V4_MAINNET_MARKETPLACE_ADDRESS,import.meta.env.VITE_V4_MAINNET_ESCROW_ADDRESS);
}

export type ListingNftAsset = {
  address: string;
  collection_address: string;
  item_index: string;
  type: "username" | "phone_number" | "gift";
  name: string;
  description: string;
  image_url: string | null;
  collection_authorized?: boolean;
  verification_status?: string;
};

type PendingListing = {
  asset: ListingNftAsset;
  productId: string;
  queryId: string;
  escrowId: string;
  price: string;
  saleTerms?: V4SaleTerms;
  description: string;
  marketplaceAddress: string;
  escrowAddress: string;
  sellerWallet: string;
  step: "registration" | "transfer" | "sync";
  publishAttemptedAt?: number;
  transferAttemptedAt?: number;
  transferAcknowledgedAt?: number;
};

export function useNftListing(onComplete: () => void | Promise<void>) {
  const { t } = useLanguage();
  const [tonConnectUI] = useTonConnectUI();
  const { walletAddress, isWalletVerified, walletVerification } = useVerifiedTonWallet();
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [listingMessage, setListingMessage] = useState("");
  const [pendingListing, setPendingListing] = useState<PendingListing | null>(null);
  const [registrationStatus, setRegistrationStatus] = useState("");
  const [walletConfirmation, setWalletConfirmation] = useState(false);
  const busyRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const [retryCustodyAvailable, setRetryCustodyAvailable] = useState(false);
  const publishRequestRef = useRef(0);

  useEffect(() => {
    publishRequestRef.current += 1;
    busyRef.current = false;
    stopRequestedRef.current = false;
    setRetryCustodyAvailable(false);
    setPublishing(false);
    setWalletConfirmation(false);

    return () => {
      publishRequestRef.current += 1;
    };
  }, [walletAddress, isWalletVerified]);

  function pendingKey(seller: string, asset: string) {
    return "ton-marketplace-pending-listing-v3:" + Address.parse(seller).toRawString() + ":" + Address.parse(asset).toRawString();
  }

  // Only unresolved requests are persisted, isolated by seller and NFT.
  // Read the previous singleton only when it belongs to this exact NFT.
  function getPendingListing(seller: string, asset: string): PendingListing | null {
    const key = pendingKey(seller, asset);
    const scoped = localStorage.getItem(key);
    const legacy = localStorage.getItem("ton-marketplace-pending-listing-v2");
    function parse(raw: string): PendingListing {
      const value = JSON.parse(raw) as PendingListing;
      if (!value?.asset || typeof value.productId !== "string" ||
          typeof value.queryId !== "string" || typeof value.price !== "string" ||
          typeof value.sellerWallet !== "string" || typeof value.marketplaceAddress !== "string" ||
          typeof value.escrowAddress !== "string" ||
          !["registration", "transfer", "sync"].includes(value.step)) {
        throw new Error("Invalid unresolved listing. No new payment was sent.");
      }
      return value;
    }
    if (scoped) {
      const value = parse(scoped);
      if (pendingKey(value.sellerWallet, value.asset.address) !== key) throw new Error("Unresolved listing identity mismatch.");
      return value;
    }
    if (legacy) {
      const value = parse(legacy);
      if (pendingKey(value.sellerWallet, value.asset.address) === key) return value;
    }
    return null;
  }

  function persistPendingListing(value: PendingListing | null, completed?: PendingListing) {
    const identity = value ?? completed;
    if (!identity) throw new Error("Missing listing identity.");
    const key = pendingKey(identity.sellerWallet, identity.asset.address);
    const legacy = localStorage.getItem("ton-marketplace-pending-listing-v2");
    let matchingLegacy = false;
    if (legacy) {
      const previous = JSON.parse(legacy) as PendingListing;
      matchingLegacy = pendingKey(previous.sellerWallet, previous.asset.address) === key;
    }
    if (value) {
      localStorage.setItem(key, JSON.stringify(value));
    } else {
      localStorage.removeItem(key);
    }
    // Migrate only this NFT; never delete another unresolved payment record.
    if (matchingLegacy) localStorage.removeItem("ton-marketplace-pending-listing-v2");
    setPendingListing(value);
  }

  function getRecoverableAssets(seller: string): ListingNftAsset[] {
    const assets: ListingNftAsset[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || (!key.startsWith("ton-marketplace-pending-listing-v3:") && key !== "ton-marketplace-pending-listing-v2")) continue;
      try {
        const pending = JSON.parse(localStorage.getItem(key) ?? "null") as PendingListing | null;
        if (pending?.asset && (pending.transferAttemptedAt || pending.step === "sync") &&
            Address.parse(pending.sellerWallet).equals(Address.parse(seller))) assets.push(pending.asset);
      } catch { /* malformed record is not a recoverable asset */ }
    }
    return assets;
  }

  async function handlePublish(selectedAsset: ListingNftAsset, price: string, description = "", saleTerms?:V4SaleTerms) {
    if (!isWalletVerified || !walletVerification || busyRef.current) return;
    if (!/^\d+(\.\d{1,9})?$/.test(price.trim()) || Number(price) <= 0 || Number(price) > 1000000000) { setPublishError(t("Invalid sale price.", "出售价格无效。")); return; }

    const sellerWallet = walletVerification.address;
    const wallet = tonConnectUI.wallet;
    if (!wallet || wallet.account.address !== sellerWallet || wallet.account.chain !== "-239") {
      setPublishError("当前连接的钱包与已验证的 TON 主网钱包不一致。");
      return;
    }

    const requestId = ++publishRequestRef.current;
    busyRef.current = true;
    stopRequestedRef.current = false;
    setPublishing(true);
    resetListingFeedback();
    setListingMessage(t("Preparing your listing…", "正在准备上架……"));

    try {
      if (getPendingListing(sellerWallet, selectedAsset.address)) throw new Error(t("This NFT already has an unresolved listing. No new payment was sent.", "此 NFT 尚有未完成的上架，未发送新付款。"));
      if (selectedAsset.collection_authorized !== true) {
        throw new Error(t("This collection has not been approved for on-chain custody. Wallet discovery is not listing authorization.", "该集合尚未获得链上托管授权；钱包资产展示不代表允许上架。"));
      }
      if (selectedAsset.type !== "username" && selectedAsset.type !== "gift") {
        throw new Error(t("This collection kind is not enabled for V3 Mainnet custody.", "当前 NFT 类型尚未开放 V3 主网托管。"));
      }
      await ensureAnonymousSession();
      const { data: state, error: stateError } = await anonymousSupabase.functions.invoke(
        "marketplace-v2-state",
        { body: { action: "next-listing-ids", chain_version: import.meta.env.VITE_V4_LISTING_ENABLED === "true" ? "v4" : "v3", item_address: selectedAsset.address, wallet_address: sellerWallet } },
      );
      if (stateError) throw new Error(state?.error || stateError.message || "Unable to read Marketplace V2 state");
      if (state?.success !== true || typeof state.marketplace_address !== "string" ||
          typeof state.escrow_address !== "string" || typeof state.next_product_id !== "string" ||
          typeof state.next_query_id !== "string") {
        throw new Error(typeof state?.error === "string" ? state.error : "Marketplace V2 mainnet contracts are not configured.");
      }
      const expectedVersion = import.meta.env.VITE_V4_LISTING_ENABLED === "true" ? "v4" : "v3";
      if(saleTerms&&expectedVersion!=="v4")throw Error("Sale terms require V4");
      if (route(state.marketplace_address,state.escrow_address) !== expectedVersion ||
          state.chain_version !== expectedVersion + "-mainnet") {
        throw new Error("上架接口返回的合约不是已部署的生产 V3 Marketplace 和 Escrow。未发送钱包交易。");
      }
      if (state.listing_enabled !== true) {
        throw new Error(t("Marketplace V2 NFT listing is paused until deployment and testnet rehearsal are approved.", "Marketplace V2 尚未完成部署及测试网验收，NFT 上架仍处于关闭状态。"));
      }
      if (state.escrow_configured !== true || state.treasury_configured !== true) {
        throw new Error(t("Marketplace V2 Escrow and platform treasury must both be configured before listing.", "上架前必须完成 Marketplace V2 Escrow 和平台金库配置。"));
      }

      // Official Telegram usernames are enabled on the deployed Escrow; numbers remain disabled.
      // The server still checks the collection allowlist and on-chain custody registration.
      const kind = selectedAsset.type === "username" ? MarketplaceV2AssetKind.Username : MarketplaceV2AssetKind.Gift;
      const productId = BigInt(state.next_product_id);
      const queryId = BigInt(state.next_query_id);
      const pending: PendingListing = {
        asset: selectedAsset,
        productId: productId.toString(),
        queryId: queryId.toString(),
        escrowId: "0",
        price: price.trim(),
        ...(saleTerms?{saleTerms}:{}),
        description: description.trim(),
        marketplaceAddress: state.marketplace_address,
        escrowAddress: state.escrow_address,
        sellerWallet,
        step: "registration",
        publishAttemptedAt: Date.now(),
        transferAttemptedAt: undefined,
      };

      if (requestId !== publishRequestRef.current || tonConnectUI.wallet?.account.address !== sellerWallet || tonConnectUI.wallet?.account.chain !== "-239" || getPendingListing(sellerWallet, selectedAsset.address)) throw new Error(t("Wallet or pending listing changed. No new payment was sent.", "钱包或待上架记录已变化，未发送新付款。"));
      // Persist the identifiers before opening the wallet so a reload cannot
      // orphan a listing that was already accepted by Marketplace V2.
      persistPendingListing(pending);

      const payloadInput = {
        expectedProductId: productId,
        queryId,
        nftItem: selectedAsset.address,
        collection: selectedAsset.collection_address,
        itemIndex: BigInt(selectedAsset.item_index),
        kind,
        priceTon: pending.price,
      };
      const payload = saleTerms ? buildPublishProductV4Payload(payloadInput,saleTerms) : buildPublishProductV2Payload(payloadInput);
      setListingMessage(t("Confirm the listing fee in your wallet. The NFT transfer will require a separate wallet confirmation.", "请在钱包确认上架费用。之后钱包会另行请求确认 NFT 托管。"));
      try {
        currentListing(pending, requestId);
        setWalletConfirmation(true);
        await withWalletTimeout(tonConnectUI.sendTransaction({
          validUntil: Math.floor(Date.now() / 1000) + 300,
          network: "-239",
          from: sellerWallet,
          messages: [{
            address: pending.marketplaceAddress,
            amount: MARKETPLACE_V2_LISTING_MESSAGE_VALUE.toString(),
            payload,
          }],
        }));
      } catch (cause) {
        if (cause instanceof Error && cause.name === "UserRejectsError" && requestId === publishRequestRef.current) {
          currentListing(pending, requestId, true);
          persistPendingListing(null, pending);
          setListingMessage("");
          setPublishError(t("Transaction cancelled. You can sell again.", "交易已取消，可以重新出售。"));
          return;
        }
        // TON Connect can fail to acknowledge a transaction that reached
        // Mainnet. Never replay a 0.2 TON registration on this error.
        if (requestId === publishRequestRef.current) {
          setPublishError(t("Wallet confirmation is uncertain. Select Continue listing to check the existing request without paying again.", "钱包确认结果暂不明确。请点击继续上架，系统将核对原请求，不会重复支付。"));
        }
        return;
      } finally { if (requestId === publishRequestRef.current) setWalletConfirmation(false); }
      if (requestId !== publishRequestRef.current) return;
      await advanceListing(pending, requestId);
    } catch (error) {
      if (requestId === publishRequestRef.current) {
        setPublishError(error instanceof Error ? error.message : "NFT listing failed.");
      }
    } finally {
      // Success and uncertain wallet acknowledgements must both release the
      // busy flag. The persisted registration still prevents a second payment.
      if (requestId === publishRequestRef.current) { busyRef.current = false; setPublishing(false); setWalletConfirmation(false); }
    }
  }

  // A missing wallet acknowledgement is not evidence that nothing was sent.
  // Keep the original request and never replay either wallet transaction.
  async function withWalletTimeout<T>(promise: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([promise, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Wallet acknowledgement timed out")), 90000);
      })]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  function currentListing(pending: PendingListing, requestId: number, recordWalletResult = false) {
    if ((!recordWalletResult && stopRequestedRef.current) || requestId !== publishRequestRef.current ||
        tonConnectUI.wallet?.account.address !== pending.sellerWallet ||
        tonConnectUI.wallet?.account.chain !== "-239" ||
        !route(pending.marketplaceAddress,pending.escrowAddress)) {
      throw new Error(t("Wallet changed. Reconnect the original seller wallet to continue.", "钱包已变化，请连接原卖家钱包继续上架。"));
    }
    const saved = getPendingListing(pending.sellerWallet, pending.asset.address);
    if (!saved || JSON.stringify(saved) !== JSON.stringify(pending)) {
      throw new Error(t("The original listing changed. Reload to continue safely.", "原上架记录已变化，请刷新页面后继续。"));
    }
  }

  // Invoked only from a seller's explicit listing/continue action, not on
  // mount. Read-only checks run internally; wallet authorization is separate.
  async function advanceListing(initial: PendingListing, requestId: number, retryCustody = false) {
    let pending = initial;
    setListingMessage("");
    setRegistrationStatus(t("Preparing your listing…", "正在准备上架，请保持页面打开……"));
    for (let attempt = 0; attempt < 20; attempt++) {
      currentListing(pending, requestId);
      await ensureAnonymousSession();
      currentListing(pending, requestId);
      const body = {
        chain_version: route(pending.marketplaceAddress,pending.escrowAddress),
        query_id: pending.queryId, product_id: pending.productId,
        wallet_address: pending.sellerWallet, item_address: pending.asset.address,
        collection_address: pending.asset.collection_address,
        item_index: pending.asset.item_index, kind: pending.asset.type, price: pending.price,
        ...(pending.saleTerms?{expires_at:pending.saleTerms.expiresAt,anchor_micros:pending.saleTerms.anchorMicros}:{}),
      };
      const { data, error } = await anonymousSupabase.functions.invoke("marketplace-v2-state", {
        body: { ...body, action: "escrow-registration" },
      });
      currentListing(pending, requestId);
      if (error || data?.success !== true) {
        throw new Error(t("Unable to check listing status. Continue the existing listing; no payment is repeated.", "暂时无法查询上架状态，请继续原上架流程，不会重复支付。"));
      }
      if (data.chain_version !== undefined && data.chain_version !== body.chain_version + "-mainnet") throw new Error("Listing response version mismatch");
      if (body.chain_version === "v4" && data.chain_version !== "v4-mainnet") throw new Error("V4 listing response binding missing");
      if (data.record_matches === false || (data.registered === true && data.price_verified !== true)) {
        throw new Error(t("The on-chain listing identity or price does not match. No NFT was transferred.", "链上商品身份或售价不一致，已停止操作，不会转移 NFT。"));
      }
      if (data.registered === true && typeof data.escrow_id === "string" &&
          /^[1-9]\d*$/.test(data.escrow_id)) {
        if (data.record_matches !== true || data.price_verified !== true || data.listing_enabled !== true ||
            (pending.escrowId !== "0" && pending.escrowId !== data.escrow_id)) {
          throw new Error(t("Listing safety checks failed. The original request is preserved.", "上架安全核验未通过，原记录已保留。"));
        }
        if (data.record_status === 1) {
          pending = { ...pending, escrowId: data.escrow_id, step: "sync" };
          persistPendingListing(pending);
          setRegistrationStatus(t("Publishing your NFT…", "正在发布商品……"));
          currentListing(pending, requestId);
          const result = await anonymousSupabase.functions.invoke("publish-nft-product", {
            body: { ...body, escrow_id: pending.escrowId, name: pending.asset.name, description: pending.description },
          });
          currentListing(pending, requestId);
          if (result.error || result.data?.success !== true) {
            let detail = result.data;
            if (result.error && "context" in result.error && result.error.context instanceof Response) {
              try { detail = await result.error.context.clone().json(); } catch { /* retain generic error */ }
            }
            throw new Error([detail?.code, detail?.error].filter(Boolean).join(": ") || result.error?.message || t("Unable to publish NFT.", "商品同步失败。"));
          }
          currentListing(pending, requestId);
          persistPendingListing(null, pending);
          setRegistrationStatus("");
          setListingMessage(t("NFT listed successfully!", "NFT 已成功上架！"));
          void onComplete();
          return;
        }
        if (data.record_status !== 0 || pending.step === "sync") {
          throw new Error(t("Listing state is not eligible to proceed.", "当前上架状态不允许继续。"));
        }
        const priorAttemptExpired = typeof pending.transferAttemptedAt === "number" &&
          Number.isFinite(pending.transferAttemptedAt) && Date.now() - pending.transferAttemptedAt >= 600000;
        const mayOfferRetry = priorAttemptExpired && !pending.transferAcknowledgedAt;
        if (!pending.transferAttemptedAt || mayOfferRetry) {
          const live = await anonymousSupabase.functions.invoke("nft-wallet-assets", { body: { wallet_address: pending.sellerWallet } });
          currentListing(pending, requestId);
          if (live.error || live.data?.success !== true || !Array.isArray(live.data.items) || !live.data.items.some((a: ListingNftAsset) => Address.parse(a.address).equals(Address.parse(pending.asset.address)) && a.collection_authorized === true)) {
            throw new Error(t("The original NFT is not in the verified seller wallet.", "原 NFT 不在已验证卖家钱包资产列表中。"));
          }
          if (pending.transferAttemptedAt && !retryCustody) {
            setRetryCustodyAvailable(true);
            setRegistrationStatus(t("The previous wallet request expired and the NFT is still in your wallet. You may request a new custody confirmation; the original registration will not be paid again.", "此前钱包请求已过期，NFT 仍在你的钱包。可以重新请求托管确认，不会再次支付登记款。"));
            return;
          }
          if (pending.transferAttemptedAt && !mayOfferRetry) throw new Error("Previous wallet request is not eligible for retry.");
          retryCustody = false;
          pending = { ...pending, escrowId: data.escrow_id, step: "transfer" };
          persistPendingListing(pending);
          currentListing(pending, requestId);
          setRegistrationStatus(t(
            "Confirm NFT custody in your wallet. The NFT will be publicly listed at " + pending.price + " TON.",
            "请在钱包确认 NFT 托管。商品将以 " + pending.price + " TON 公开出售。"
          ));
          const payload = buildNftEscrowTransferPayload(BigInt(pending.queryId), pending.escrowAddress, pending.sellerWallet);
          const destination = Address.parse(pending.asset.address).toString({ bounceable: true, testOnly: false });
          currentListing(pending, requestId);
          pending = { ...pending, transferAttemptedAt: Date.now(), transferAcknowledgedAt: undefined };
          persistPendingListing(pending);
          try {
            setWalletConfirmation(true);
            await withWalletTimeout(tonConnectUI.sendTransaction({
              validUntil: Math.floor(Date.now() / 1000) + 300, network: "-239", from: pending.sellerWallet,
              messages: [{ address: destination, amount: MARKETPLACE_V2_NFT_TRANSFER_MESSAGE_VALUE.toString(), payload }],
            }));
          } catch (cause) {
            if (cause instanceof Error && cause.name === "UserRejectsError") {
              currentListing(pending, requestId, true);
              pending = { ...pending, transferAttemptedAt: undefined, transferAcknowledgedAt: undefined };
              persistPendingListing(pending);
              setRetryCustodyAvailable(true);
              setRegistrationStatus(t("Transaction cancelled. You can confirm custody again without repeating registration.", "交易已取消，可重新确认托管，不会重复支付登记款。"));
              return;
            }
            throw new Error(t("Wallet confirmation is uncertain. Check the same listing again before any retry.", "钱包确认结果暂不明确，请先重新查询此商品状态。"));
          } finally { if (requestId === publishRequestRef.current) setWalletConfirmation(false); }
          // Preserve positive wallet acknowledgement even if the user hid the dialog.
          currentListing(pending, requestId, true);
          pending = { ...pending, transferAcknowledgedAt: Date.now() };
          persistPendingListing(pending);
          currentListing(pending, requestId);
          attempt = -1;
        }
        setRegistrationStatus(t("Waiting for NFT custody confirmation…", "正在等待链上确认，请保持页面打开……"));
      }
      await new Promise<void>(resolve => setTimeout(resolve, 3000));
    }
    currentListing(pending, requestId);
    setRegistrationStatus(t("Custody is not confirmed yet. Check status again without repeating payment.", "托管尚未确认，可重新查询状态，不会重复付款。"));
  }

  async function continueListing(pending: PendingListing, retryCustody = false) {
    if (busyRef.current || !isWalletVerified || walletVerification?.address !== pending.sellerWallet) return;
    const requestId = ++publishRequestRef.current;
    busyRef.current = true;
    stopRequestedRef.current = false;
    setPublishing(true);
    resetListingFeedback();
    setPendingListing(pending);
    try {
      await advanceListing(pending, requestId, retryCustody);
    } catch (error) {
      if (requestId === publishRequestRef.current) {
        setPublishError(error instanceof Error ? error.message : t("Unable to continue listing.", "无法继续上架。"));
      }
    } finally {
      if (requestId === publishRequestRef.current) { busyRef.current = false; setPublishing(false); setWalletConfirmation(false); }
    }
  }

  function resetListingFeedback() {
    setPublishError(""); setListingMessage(""); setRegistrationStatus(""); setRetryCustodyAvailable(false);
  }

  function stopListing() { stopRequestedRef.current = true; }

  return { publishing, walletConfirmation, publishError, listingMessage, registrationStatus, pendingListing, getPendingListing, getRecoverableAssets, handlePublish, continueListing, resetListingFeedback, retryCustodyAvailable, stopListing };
}
