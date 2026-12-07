import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { TonConnectButton, useTonConnectUI } from "@tonconnect/ui-react";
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
import { useVerifiedTonWallet } from "../hooks/useVerifiedTonWallet.ts";

const PRODUCTION_V3_MARKETPLACE = Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg");
const PRODUCTION_V3_ESCROW = Address.parse("EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC");

type NftAsset = {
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
  asset: NftAsset;
  productId: string;
  queryId: string;
  escrowId: string;
  price: string;
  description: string;
  marketplaceAddress: string;
  escrowAddress: string;
  sellerWallet: string;
  step: "registration" | "transfer" | "sync";
  publishAttemptedAt?: number;
  transferAttemptedAt?: number;
};

export function PublishPage() {
  const { t } = useLanguage();

  const [tonConnectUI] = useTonConnectUI();
  const publishParams = new URLSearchParams(window.location.search);
  const adminQuickPublish = publishParams.get("adminQuick") === "1";
  const requestedAssetAddress = adminQuickPublish ? publishParams.get("asset") : null;
  const requestedPrice = adminQuickPublish ? publishParams.get("price") : null;

  const {
    walletAddress,
    connecting,
    verifying,
    walletVerification,
    proofMessage,
    isWalletVerified,
    connectAndVerifyWallet,
  } = useVerifiedTonWallet();

  const [assets, setAssets] = useState<NftAsset[]>([]);
  const [assetsTruncated, setAssetsTruncated] = useState(false);
  const [selectedAddress, setSelectedAddress] = useState("");
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetsError, setAssetsError] = useState("");
  const [price, setPrice] = useState(requestedPrice ?? "");
  const [description, setDescription] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [listingMessage, setListingMessage] = useState("");
  const [pendingListing, setPendingListing] = useState<PendingListing | null>(null);
  const [registrationStatus, setRegistrationStatus] = useState("");
  const assetsRequestRef = useRef(0);
  const publishRequestRef = useRef(0);

  useEffect(() => {
    publishRequestRef.current += 1;
    setPublishing(false);

    return () => {
      publishRequestRef.current += 1;
    };
  }, [walletAddress, isWalletVerified]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("ton-marketplace-pending-listing-v2");
      if (!saved) return;
      const parsed = JSON.parse(saved) as PendingListing;
      if (
        parsed &&
        parsed.asset &&
        typeof parsed.productId === "string" &&
        typeof parsed.queryId === "string" &&
        typeof parsed.sellerWallet === "string" &&
        typeof parsed.marketplaceAddress === "string" &&
        typeof parsed.escrowAddress === "string" &&
        ["registration", "transfer", "sync"].includes(parsed.step)
      ) {
        setPendingListing(parsed);
      } else {
        localStorage.removeItem("ton-marketplace-pending-listing-v2");
      }
    } catch {
      localStorage.removeItem("ton-marketplace-pending-listing-v2");
    }
  }, []);

  function persistPendingListing(value: PendingListing | null) {
    setPendingListing(value);
    if (value) {
      localStorage.setItem("ton-marketplace-pending-listing-v2", JSON.stringify(value));
    } else {
      localStorage.removeItem("ton-marketplace-pending-listing-v2");
    }
  }

  useEffect(() => {
    let cancelled = false;
    const requestId = ++assetsRequestRef.current;

    async function loadAssets() {
      if (!isWalletVerified || !walletAddress) {
        setAssets([]);
        setSelectedAddress("");
        setAssetsError("");
        setAssetsLoading(false);
        return;
      }

      setAssetsLoading(true);
      setAssetsTruncated(false);
      setAssetsError("");
      setAssets([]);
      setSelectedAddress("");

      try {
        await ensureAnonymousSession();

        const { data, error } = await anonymousSupabase.functions.invoke(
          "nft-wallet-assets",
          { body: { wallet_address: walletAddress } },
        );

        if (error) {
          throw new Error(error.message || "读取 NFT 失败");
        }

        if (data?.success !== true || !Array.isArray(data.items)) {
          throw new Error(
            typeof data?.error === "string"
              ? data.error
              : "服务器返回的 NFT 数据格式不正确",
          );
        }

        if (!cancelled && requestId === assetsRequestRef.current) {
          const validAssets = data.items.filter(
            (item: NftAsset) =>
              typeof item.address === "string" &&
              typeof item.collection_address === "string" &&
              typeof item.item_index === "string" &&
              /^\d+$/.test(item.item_index) &&
              ["username", "phone_number", "gift"].includes(item.type),
          ) as NftAsset[];

          const visibleAssets = adminQuickPublish && requestedAssetAddress
            ? validAssets.filter((item) => item.address === requestedAssetAddress)
            : validAssets;
          setAssets(visibleAssets);
          setAssetsTruncated(data.truncated === true);
          if (visibleAssets.length > 0) {
            setSelectedAddress(visibleAssets[0].address);
          } else if (adminQuickPublish && requestedAssetAddress) {
            setAssetsError("快速上传指定的 NFT 已不在当前已验证钱包中，请返回管理员页面重新核验。");
          }
        }
      } catch (error) {
        if (!cancelled && requestId === assetsRequestRef.current) {
          setAssetsError(
            error instanceof Error
              ? error.message
              : "读取 NFT 失败，请稍后重试。",
          );
        }
      } finally {
        if (!cancelled && requestId === assetsRequestRef.current) {
          setAssetsLoading(false);
        }
      }
    }

    void loadAssets();

    return () => {
      cancelled = true;
      assetsRequestRef.current += 1;
    };
  }, [isWalletVerified, walletAddress]);

  async function refreshAssets() {
    if (!isWalletVerified || !walletAddress) return;

    const requestId = ++assetsRequestRef.current;

    setAssetsError("");
    setAssets([]);
    setSelectedAddress("");
    setAssetsLoading(true);
      setAssetsTruncated(false);

    try {
      await ensureAnonymousSession();

      if (requestId !== assetsRequestRef.current) return;

      const { data, error } = await anonymousSupabase.functions.invoke(
        "nft-wallet-assets",
        { body: { wallet_address: walletAddress } },
      );

      if (requestId !== assetsRequestRef.current) return;

      if (error || data?.success !== true || !Array.isArray(data.items)) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : error?.message || "读取 NFT 失败",
        );
      }

      const validAssets = data.items.filter(
        (item: NftAsset) =>
          typeof item.address === "string" &&
          typeof item.collection_address === "string" &&
          typeof item.item_index === "string" &&
          /^\d+$/.test(item.item_index) &&
          ["username", "phone_number", "gift"].includes(item.type),
      ) as NftAsset[];

      const visibleAssets = adminQuickPublish && requestedAssetAddress
        ? validAssets.filter((item) => item.address === requestedAssetAddress)
        : validAssets;
      setAssets(visibleAssets);
      setAssetsTruncated(data.truncated === true);

      if (visibleAssets.length > 0) {
        setSelectedAddress(visibleAssets[0].address);
      } else if (adminQuickPublish && requestedAssetAddress) {
        setAssetsError("快速上传指定的 NFT 已不在当前已验证钱包中，请返回管理员页面重新核验。");
      }
    } catch (error) {
      if (requestId === assetsRequestRef.current) {
        setAssetsError(
          error instanceof Error ? error.message : "读取 NFT 失败",
        );
      }
    } finally {
      if (requestId === assetsRequestRef.current) {
        setAssetsLoading(false);
      }
    }
  }

  const selectedAsset = assets.find(
    (item) => item.address === selectedAddress,
  );

  const priceNumber = Number(price);

  const validPrice = price.trim() !== "" &&
    Number.isFinite(priceNumber) &&
    priceNumber > 0 &&
    priceNumber <= 1000000000;

  async function handlePublish() {
    if (!isWalletVerified || !walletVerification || !selectedAsset || !validPrice ||
        publishing || pendingListing) return;

    const sellerWallet = walletVerification.address;
    const wallet = tonConnectUI.wallet;
    if (!wallet || wallet.account.address !== sellerWallet || wallet.account.chain !== "-239") {
      setPublishError("当前连接的钱包与已验证的 TON 主网钱包不一致。");
      return;
    }

    const requestId = ++publishRequestRef.current;
    setPublishing(true);
    setPublishError("");
    setListingMessage(t("Preparing your listing…", "正在准备上架……"));

    try {
      if (selectedAsset.collection_authorized !== true) {
        throw new Error(t("This collection has not been approved for on-chain custody. Wallet discovery is not listing authorization.", "该集合尚未获得链上托管授权；钱包资产展示不代表允许上架。"));
      }
      if (selectedAsset.type !== "username" && selectedAsset.type !== "gift") {
        throw new Error(t("This collection kind is not enabled for V3 Mainnet custody.", "当前 NFT 类型尚未开放 V3 主网托管。"));
      }
      await ensureAnonymousSession();
      const { data: state, error: stateError } = await anonymousSupabase.functions.invoke(
        "marketplace-v2-state",
        { body: { action: "next-listing-ids", item_address: selectedAsset.address, wallet_address: sellerWallet } },
      );
      if (stateError) throw new Error(state?.error || stateError.message || "Unable to read Marketplace V2 state");
      if (state?.success !== true || typeof state.marketplace_address !== "string" ||
          typeof state.escrow_address !== "string" || typeof state.next_product_id !== "string" ||
          typeof state.next_query_id !== "string") {
        throw new Error(typeof state?.error === "string" ? state.error : "Marketplace V2 mainnet contracts are not configured.");
      }
      if (!Address.parse(state.marketplace_address).equals(PRODUCTION_V3_MARKETPLACE) ||
          !Address.parse(state.escrow_address).equals(PRODUCTION_V3_ESCROW)) {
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
        description: description.trim(),
        marketplaceAddress: state.marketplace_address,
        escrowAddress: state.escrow_address,
        sellerWallet,
        step: "registration",
        publishAttemptedAt: Date.now(),
        transferAttemptedAt: undefined,
      };

      // Persist the identifiers before opening the wallet so a reload cannot
      // orphan a listing that was already accepted by Marketplace V2.
      setPendingListing(pending);
      localStorage.setItem("ton-marketplace-pending-listing-v2", JSON.stringify(pending));

      const payload = buildPublishProductV2Payload({
        expectedProductId: productId,
        queryId,
        nftItem: selectedAsset.address,
        collection: selectedAsset.collection_address,
        itemIndex: BigInt(selectedAsset.item_index),
        kind,
        priceTon: pending.price,
      });
      setListingMessage(t("Confirm the listing fee in your wallet. The NFT transfer will require a separate wallet confirmation.", "请在钱包确认上架费用。之后钱包会另行请求确认 NFT 托管。"));
      try {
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
      } catch {
        // TON Connect can fail to acknowledge a transaction that reached
        // Mainnet. Never replay a 0.2 TON registration on this error.
        if (requestId === publishRequestRef.current) {
          setPublishError(t("Wallet confirmation is uncertain. Select Continue listing to check the existing request without paying again.", "钱包确认结果暂不明确。请点击继续上架，系统将核对原请求，不会重复支付。"));
        }
        return;
      }
      if (requestId !== publishRequestRef.current) return;
      await advanceListing(pending, requestId);
    } catch (error) {
      if (requestId === publishRequestRef.current) {
        setPublishError(error instanceof Error ? error.message : "NFT listing failed.");
      }
    } finally {
      // Success and uncertain wallet acknowledgements must both release the
      // busy flag. The persisted registration still prevents a second payment.
      if (requestId === publishRequestRef.current) setPublishing(false);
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

  function currentListing(pending: PendingListing, requestId: number) {
    if (requestId !== publishRequestRef.current ||
        tonConnectUI.wallet?.account.address !== pending.sellerWallet ||
        tonConnectUI.wallet?.account.chain !== "-239" ||
        !Address.parse(pending.marketplaceAddress).equals(PRODUCTION_V3_MARKETPLACE) ||
        !Address.parse(pending.escrowAddress).equals(PRODUCTION_V3_ESCROW)) {
      throw new Error(t("Wallet changed. Reconnect the original seller wallet to continue.", "钱包已变化，请连接原卖家钱包继续上架。"));
    }
    const saved = JSON.parse(localStorage.getItem("ton-marketplace-pending-listing-v2") ?? "null") as PendingListing | null;
    if (!saved || JSON.stringify(saved) !== JSON.stringify(pending)) {
      throw new Error(t("The original listing changed. Reload to continue safely.", "原上架记录已变化，请刷新页面后继续。"));
    }
  }

  // Invoked only from a seller's explicit listing/continue action, not on
  // mount. Read-only checks run internally; wallet authorization is separate.
  async function advanceListing(initial: PendingListing, requestId: number) {
    let pending = initial;
    setListingMessage("");
    setRegistrationStatus(t("Preparing your listing…", "正在准备上架，请保持页面打开……"));
    for (let attempt = 0; attempt < 20; attempt++) {
      currentListing(pending, requestId);
      await ensureAnonymousSession();
      currentListing(pending, requestId);
      const body = {
        query_id: pending.queryId, product_id: pending.productId,
        wallet_address: pending.sellerWallet, item_address: pending.asset.address,
        collection_address: pending.asset.collection_address,
        item_index: pending.asset.item_index, kind: pending.asset.type, price: pending.price,
      };
      const { data, error } = await anonymousSupabase.functions.invoke("marketplace-v2-state", {
        body: { ...body, action: "escrow-registration" },
      });
      currentListing(pending, requestId);
      if (error || data?.success !== true) {
        throw new Error(t("Unable to check listing status. Continue the existing listing; no payment is repeated.", "暂时无法查询上架状态，请继续原上架流程，不会重复支付。"));
      }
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
          persistPendingListing(null);
          setRegistrationStatus("");
          setListingMessage(t("NFT listed successfully!", "NFT 已成功上架！"));
          void refreshAssets();
          return;
        }
        if (data.record_status !== 0 || pending.step === "sync") {
          throw new Error(t("Listing state is not eligible to proceed.", "当前上架状态不允许继续。"));
        }
        if (!pending.transferAttemptedAt) {
          if (!assets.some(a => Address.parse(a.address).equals(Address.parse(pending.asset.address)) &&
              a.collection_authorized === true)) {
            throw new Error(t("The original NFT is not in the verified seller wallet.", "原 NFT 不在已验证卖家钱包资产列表中。"));
          }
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
          pending = { ...pending, transferAttemptedAt: Date.now() };
          persistPendingListing(pending);
          try {
            await withWalletTimeout(tonConnectUI.sendTransaction({
              validUntil: Math.floor(Date.now() / 1000) + 300, network: "-239", from: pending.sellerWallet,
              messages: [{ address: destination, amount: MARKETPLACE_V2_NFT_TRANSFER_MESSAGE_VALUE.toString(), payload }],
            }));
          } catch {
            throw new Error(t("Wallet confirmation is uncertain. Continue listing to check the same request without another transfer.", "钱包确认结果暂不明确。请继续上架，系统只会核对原请求，不会重复转移。"));
          }
          currentListing(pending, requestId);
          attempt = -1;
        }
        setRegistrationStatus(t("Waiting for NFT custody confirmation…", "正在等待链上确认，请保持页面打开……"));
      }
      await new Promise<void>(resolve => setTimeout(resolve, 3000));
    }
    currentListing(pending, requestId);
    setRegistrationStatus(t("The network is still processing. Continue listing to resume without another payment.", "链上仍在处理，请点击继续上架恢复进度，不会重复支付。"));
  }

  async function continueListing(pending: PendingListing) {
    if (publishing || !isWalletVerified || walletVerification?.address !== pending.sellerWallet) return;
    const requestId = ++publishRequestRef.current;
    setPublishing(true);
    setPublishError("");
    try {
      await advanceListing(pending, requestId);
    } catch (error) {
      if (requestId === publishRequestRef.current) {
        setPublishError(error instanceof Error ? error.message : t("Unable to continue listing.", "无法继续上架。"));
      }
    } finally {
      if (requestId === publishRequestRef.current) setPublishing(false);
    }
  }

  function getAssetTypeLabel(type: NftAsset["type"]) {
    if (type === "username") {
      return t("Collectible Username", "收藏用户名");
    }

    if (type === "phone_number") {
      return t("Collectible Number", "+888 收藏号码");
    }

    return t("Collectible Gift", "收藏礼物");
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <Link
          to="/"
          className="text-sm text-zinc-500 hover:text-white"
        >
          {t("Back to Home", "返回首页")}
        </Link>

        <h1 className="text-3xl font-semibold text-white">
          {t("Publish NFT", "发布 NFT 商品")}
        </h1>

        <p className="text-sm leading-6 text-zinc-400">
          {t(
            "Connect and verify your TON mainnet wallet to list eligible Telegram collectibles.",
            "连接并验证 TON 主网钱包，发布符合条件的 Telegram 官方收藏品。",
          )}
        </p>
      </div>

      <section className="space-y-4 rounded-3xl border border-white/10 bg-white/[0.02] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-medium text-white">
            {t("Wallet Verification", "钱包身份验证")}
          </h2>

          {isWalletVerified
            ? (
              <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">
                {t("Verified", "已验证")}
              </span>
            )
            : (
              <span className="rounded-full bg-amber-500/10 px-3 py-1 text-xs text-amber-300">
                {t("Not Verified", "尚未验证")}
              </span>
            )}
        </div>

        {!walletAddress
          ? (
            <button
              type="button"
              onClick={() => void connectAndVerifyWallet()}
              disabled={connecting || verifying}
              className="w-full rounded-full bg-white px-5 py-3 text-sm font-medium text-black disabled:opacity-50"
            >
              {connecting
                ? t("Connecting...", "正在连接...")
                : t("Connect TON Wallet", "连接 TON 钱包")}
            </button>
          )
          : (
            <div className="space-y-3">
              <div className="break-all rounded-xl bg-black/20 p-3 text-xs text-zinc-400">
                {walletAddress}
              </div>

              <TonConnectButton />

              {!isWalletVerified && (
                <button
                  type="button"
                  onClick={() => void connectAndVerifyWallet()}
                  disabled={connecting || verifying}
                  className="w-full rounded-full border border-white/20 px-5 py-3 text-sm text-white disabled:opacity-50"
                >
                  {verifying ? t("Verifying...", "正在验证...") : t(
                    "Reconnect and Verify Wallet",
                    "重新连接并验证钱包",
                  )}
                </button>
              )}

              {isWalletVerified && walletVerification && (
                <p className="text-xs text-emerald-300">
                  {t("TON mainnet wallet verified.", "TON 主网钱包验证通过。")}
                  {" "}
                  {walletVerification.walletVersion}
                </p>
              )}
            </div>
          )}

        {proofMessage && (
          <p className="whitespace-pre-wrap text-sm text-zinc-400">
            {proofMessage}
          </p>
        )}

        <p className="text-xs leading-5 text-zinc-500">
          {t(
            "Only TON mainnet wallets with successful server-side proof verification can publish.",
            "只有通过服务器签名验证的 TON 主网钱包才能发布商品。",
          )}
        </p>
      </section>

      {isWalletVerified && (
        <>
          <section className="space-y-4 rounded-3xl border border-white/10 bg-white/[0.02] p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-medium text-white">
                {t("Your Telegram Collectibles", "我的 Telegram 收藏品")}
              </h2>

              <button
                type="button"
                disabled={assetsLoading}
                onClick={() => void refreshAssets()}
                className="text-sm text-zinc-400 underline disabled:opacity-50"
              >
                {t("Refresh", "刷新")}
              </button>
            </div>

            {assetsLoading && (
              <p className="text-sm text-zinc-400">
                {t("Loading wallet assets...", "正在读取钱包 NFT...")}
              </p>
            )}
            {assetsTruncated && (
              <p className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-sm leading-6 text-amber-200">
                {t(
                  "This wallet contains more NFTs than the current retrieval limit. The list may be incomplete.",
                  "当前钱包 NFT 数量超过本次读取上限，显示的收藏品列表可能不完整。",
                )}
              </p>
            )}


            {assetsError && (
              <p className="text-sm text-red-300">{assetsError}</p>
            )}

            {!assetsLoading && !assetsError && assets.length === 0 && (
              <div className="rounded-2xl border border-dashed border-white/10 p-5 text-sm leading-6 text-zinc-400">
                {t(
                  "No Telegram collectibles were found in this wallet.",
                  "该钱包未找到 Telegram 收藏品。",
                )}
              </div>
            )}

            {assets.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {assets.map((asset) => {
                  const selected = selectedAddress === asset.address;

                  return (
                    <button
                      key={asset.address}
                      type="button"
                      onClick={() => setSelectedAddress(asset.address)}
                      className={`overflow-hidden rounded-2xl border text-left transition ${
                        selected
                          ? "border-emerald-400 bg-emerald-400/5"
                          : "border-white/10 bg-black/10 hover:border-white/30"
                      }`}
                    >
                      {asset.image_url
                        ? (
                          <div className="aspect-square w-full overflow-hidden bg-black/20">
                            <img
                              src={asset.image_url}
                              alt={asset.name}
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          </div>
                        )
                        : (
                          <div className="flex aspect-square items-center justify-center bg-black/20 text-sm text-zinc-500">
                            {t("No image", "暂无图片")}
                          </div>
                        )}

                      <div className="space-y-2 p-3">
                        <p className="text-xs text-emerald-300">
                          {getAssetTypeLabel(asset.type)}
                        </p>
                        <p className="break-words text-sm font-medium text-white">
                          {asset.name}
                        </p>
                        <p className="break-all text-xs text-zinc-500">
                          {asset.address}
                        </p>
                        {asset.collection_authorized !== true && (
                          <p className="text-xs text-amber-300">
                            {t("Wallet asset only — custody collection not approved", "仅展示钱包资产——集合尚未获得托管授权")}
                          </p>
                        )}
                        {selected && (
                          <p className="text-xs text-emerald-300">
                            {t("Selected", "已选择")}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {pendingListing && (
            <section className="space-y-3 rounded-3xl border border-white/10 p-5">
              <h2 className="text-lg font-medium text-white">{t("Your listing", "商品上架")}</h2>
              <p className="text-sm text-white">{pendingListing.asset.name} · {pendingListing.price} TON</p>
              <p className="text-xs text-zinc-400">{t("Resume the existing listing without another listing payment. Only confirm wallet requests you intend to authorize.", "继续原上架流程，不会重复支付上架费用。请仅确认你本人授权的钱包请求。")}</p>
              <button type="button" disabled={publishing} onClick={() => void continueListing(pendingListing)} className="w-full rounded-full bg-emerald-400 px-5 py-3 text-sm font-semibold text-black disabled:opacity-40">{publishing ? t("Listing in progress…", "正在上架……") : t("Continue listing", "继续上架")}</button>
              {publishError && <p className="text-sm text-red-300">{publishError}</p>}
              {(registrationStatus || listingMessage) && <p role="status" className="text-sm text-amber-200">{registrationStatus || listingMessage}</p>}
            </section>
          )}
          {!pendingListing && listingMessage && <p role="status" className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-zinc-300">{listingMessage}</p>}
          {selectedAsset && !pendingListing && (
            <section className="space-y-4 rounded-3xl border border-white/10 bg-white/[0.02] p-5">
              <h2 className="text-lg font-medium text-white">
                {t("Listing Details", "商品发布信息")}
              </h2>

              <div className="space-y-2">
                <label className="block text-sm text-zinc-300">
                  {t("Selected NFT", "已选择的 NFT")}
                </label>
                <div className="rounded-xl bg-black/20 p-3 text-sm text-white">
                  {selectedAsset.name}
                  <p className="mt-1 break-all text-xs text-zinc-500">
                    {selectedAsset.address}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="publish-price"
                  className="block text-sm text-zinc-300"
                >
                  {t("Price (TON)", "售价（TON）")}
                </label>
                <input
                  id="publish-price"
                  type="number"
                  min="0.000000001"
                  max="1000000000"
                  step="any"
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                  placeholder={t("Enter price in TON", "请输入 TON 售价")}
                  className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>

              {!adminQuickPublish && (
                <div className="space-y-2">
                  <label
                    htmlFor="publish-description"
                    className="block text-sm text-zinc-300"
                  >
                    {t("Description (Optional)", "商品描述（选填）")}
                  </label>
                  <textarea
                    id="publish-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    maxLength={2000}
                    rows={4}
                    placeholder={t(
                      "Describe your collectible...",
                      "填写商品介绍...",
                    )}
                    className="w-full resize-y rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-white outline-none focus:border-emerald-400"
                  />
                  <p className="text-right text-xs text-zinc-500">
                    {description.length}/2000
                  </p>
                </div>
              )}

              {publishError && (
                <p className="text-sm text-red-300">{publishError}</p>
              )}

              <button
                type="button"
                onClick={() => void handlePublish()}
                disabled={publishing || Boolean(pendingListing) || !validPrice ||
                  selectedAsset.collection_authorized !== true || (selectedAsset.type !== "username" && selectedAsset.type !== "gift")}
                className="w-full rounded-full bg-emerald-400 px-5 py-3 text-sm font-semibold text-black disabled:cursor-not-allowed disabled:opacity-40"
              >
                {publishing
                  ? t("Processing…", "处理中……")
                  : t("List NFT", "立即上架")}
              </button>

              <p className="text-xs leading-5 text-zinc-500">
                {t(
                  "Confirm the required wallet requests. Your NFT will be publicly listed at the specified TON price after on-chain confirmation.",
                  "请确认必要的钱包授权。链上确认后，NFT 将按你填写的 TON 售价公开上架。",
                )}
              </p>

            </section>
          )}
        </>
      )}
    </div>
  );
}

