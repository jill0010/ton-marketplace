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
import { GramTokenMark } from "../components/GramTokenMark";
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
  const [custodyReady, setCustodyReady] = useState<{pending:PendingListing;expires:number}|null>(null);
  const [registrationStatus, setRegistrationStatus] = useState("");
  const assetsRequestRef = useRef(0);
  const publishRequestRef = useRef(0);

  useEffect(() => {
    publishRequestRef.current += 1;
    setCustodyReady(null);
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

  // Read-only wallet timeout recovery. This never sends TON, replays a
  // PublishProduct message, transfers the NFT, or clears the pending record.
  async function inspectPendingRegistration(pending: PendingListing) {
    if (publishing) return;
    if (!isWalletVerified || !walletVerification ||
        walletVerification.address !== pending.sellerWallet ||
        tonConnectUI.wallet?.account.address !== pending.sellerWallet ||
        tonConnectUI.wallet?.account.chain !== "-239" ||
        !Address.parse(pending.marketplaceAddress).equals(PRODUCTION_V3_MARKETPLACE) ||
        !Address.parse(pending.escrowAddress).equals(PRODUCTION_V3_ESCROW)) {
      setPublishError("请连接并验证原卖家钱包，避免使用其他钱包恢复上架记录。");
      return;
    }
    setPublishing(true);
    setPublishError("");
    setRegistrationStatus("正在只读核对原有 Marketplace / Escrow 登记，不会发送钱包交易。");
    try {
      await ensureAnonymousSession();
      const { data, error } = await anonymousSupabase.functions.invoke(
        "marketplace-v2-state", {
          body: {
            action: "escrow-registration",
            query_id: pending.queryId,
            product_id: pending.productId,
            wallet_address: pending.sellerWallet,
            item_address: pending.asset.address,
            collection_address: pending.asset.collection_address,
            item_index: pending.asset.item_index,
            kind: pending.asset.type,
          },
        },
      );
      if (error || data?.success !== true) {
        throw new Error(data?.error || error?.message || "无法读取原有 Escrow 登记");
      }
      if (data.record_matches === false) {
        throw new Error("链上登记与原 NFT、卖家或商品编号不一致，禁止转移和重复支付。");
      }
      if (data.registered !== true || typeof data.escrow_id !== "string" ||
          !/^[1-9]\d*$/.test(data.escrow_id)) {
        setRegistrationStatus("暂未查到对应的 Escrow 登记。保留原记录，禁止重复支付或转移 NFT。");
        return;
      }
      const status = data.record_status;
      if (status !== 0 && status !== 1) {
        throw new Error("Escrow 不在可继续登记状态。原记录已保留。");
      }
      persistPendingListing({
        ...pending,
        escrowId: data.escrow_id,
        step: status === 1 ? "sync" : "transfer",
      });
      setRegistrationStatus(status === 1
        ? "原 NFT 托管登记已确认。此操作不会发送交易或自动发布，请继续核验 NFT 实际所有权。"
        : "已核实原登记成功，NFT 尚未转入托管。请核验原售价后继续托管；任何买家均可购买。");
    } catch (error) {
      setPublishError(error instanceof Error ? error.message : "登记核验失败");
    } finally {
      setPublishing(false);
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
    setListingMessage(t("Checking Marketplace V2 deployment readiness…", "正在检查 Marketplace V2 部署状态……"));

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
      setListingMessage(t("Confirm the Marketplace V2 listing request in your TON mainnet wallet…", "请在 TON 主网钱包中确认 Marketplace V2 上架请求……"));
      try {
        await tonConnectUI.sendTransaction({
          validUntil: Math.floor(Date.now() / 1000) + 300,
          network: "-239",
          from: sellerWallet,
          messages: [{
            address: pending.marketplaceAddress,
            amount: MARKETPLACE_V2_LISTING_MESSAGE_VALUE.toString(),
            payload,
          }],
        });
      } catch {
        // TON Connect can fail to acknowledge a transaction that reached
        // Mainnet. Never replay a 0.2 TON registration on this error.
        if (requestId === publishRequestRef.current) {
          setPublishError("Tonkeeper 未返回确认，但交易可能已上链。请只读核对原登记，切勿再次支付 0.2 TON。");
        }
        return;
      }
      if (requestId !== publishRequestRef.current) return;
      // Do not automatically transfer a valuable NFT: the currently deployed
      // Marketplace has no proven buyer restriction at the contract layer.
      setListingMessage("上架登记已请求。请只读核对链上登记；指定买家限制确认之前禁止自动转移 NFT。");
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

  async function resumeCustody(pending: PendingListing) {
    if (publishing || !isWalletVerified || walletVerification?.address !== pending.sellerWallet ||
        tonConnectUI.wallet?.account.address !== pending.sellerWallet ||
        tonConnectUI.wallet?.account.chain !== "-239") return;
    if (!Address.parse(pending.marketplaceAddress).equals(PRODUCTION_V3_MARKETPLACE) ||
        !Address.parse(pending.escrowAddress).equals(PRODUCTION_V3_ESCROW)) return;
    setPublishing(true);
    setPublishError("");
    try {
      await ensureAnonymousSession();
      const body = {query_id:pending.queryId,product_id:pending.productId,wallet_address:pending.sellerWallet,
        item_address:pending.asset.address,collection_address:pending.asset.collection_address,
        item_index:pending.asset.item_index,kind:pending.asset.type,price:pending.price};
      const {data,error} = await anonymousSupabase.functions.invoke("marketplace-v2-state",{body:{...body,action:"escrow-registration"}});
      if (error || data?.success !== true || data.registered !== true || data.record_matches !== true ||
          data.price_verified !== true || data.escrow_id !== pending.escrowId || data.listing_enabled !== true) {
        throw new Error("链上登记或售价核验未通过，禁止转移。链上价格（nano）："+String(data?.chain_price_nano ?? "unknown"));
      }
      if (data.record_status === 1) {
        persistPendingListing({...pending,step:"sync"});
        const result = await anonymousSupabase.functions.invoke("publish-nft-product",{body:{...body,escrow_id:pending.escrowId,name:pending.asset.name,description:pending.description}});
        if (result.error || result.data?.success !== true) {
          let detail = result.data;
          if (result.error && "context" in result.error && result.error.context instanceof Response) {
            try { detail = await result.error.context.clone().json(); } catch { /* retain generic error */ }
          }
          throw new Error([detail?.code, detail?.error].filter(Boolean).join(": ") || result.error?.message || "商品同步失败");
        }
        persistPendingListing(null);
        setRegistrationStatus("NFT 已托管，商品数据库同步成功。");
        return;
      }
      if (data.record_status !== 0 || pending.transferAttemptedAt || pending.step !== "transfer") {
        throw new Error("托管交易已请求或状态不允许。只读核对，不重复发送。");
      }
      if (!assets.some(a=>Address.parse(a.address).equals(Address.parse(pending.asset.address)) && a.collection_authorized === true)) throw new Error("原 NFT 不在已验证卖家钱包资产列表中。");
      setCustodyReady({pending,expires:Date.now()+60000});
      setRegistrationStatus("链上售价及登记已核验，请点击独立钱包确认按钮。");
    } catch(e) {
      setPublishError(e instanceof Error ? e.message : "托管恢复失败");
    } finally {setPublishing(false);}
  }

  async function confirmCustody() {
    const ready = custodyReady;
    setCustodyReady(null);
    if (!ready || ready.expires < Date.now() || publishing || !isWalletVerified ||
        walletVerification?.address !== ready.pending.sellerWallet ||
        tonConnectUI.wallet?.account.address !== ready.pending.sellerWallet ||
        tonConnectUI.wallet?.account.chain !== "-239") {setPublishError("核验已过期或钱包变化，请重新核验。");return;}
    const pending = ready.pending;
    const saved = JSON.parse(localStorage.getItem("ton-marketplace-pending-listing-v2") ?? "null") as PendingListing|null;
    if (!saved || saved.transferAttemptedAt || JSON.stringify(saved) !== JSON.stringify(pending)) {setPublishError("原登记已变化，禁止重复发送。");return;}
    setPublishing(true);
    setPublishError("");
    try {
      persistPendingListing({...pending,transferAttemptedAt:Date.now()});
      try { await tonConnectUI.sendTransaction({validUntil:Math.floor(Date.now()/1000)+300,network:"-239",from:pending.sellerWallet,messages:[{address:Address.parse(pending.asset.address).toString({bounceable:true,testOnly:false}),amount:MARKETPLACE_V2_NFT_TRANSFER_MESSAGE_VALUE.toString(),payload:buildNftEscrowTransferPayload(BigInt(pending.queryId),pending.escrowAddress,pending.sellerWallet)}]}); } catch(e) {
        if (e instanceof Error && e.message.includes("SendTransactionRequest validation failed: Wrong 'address' format in message at index 0")) persistPendingListing({...pending,transferAttemptedAt:undefined});
        throw e;
      }
      setRegistrationStatus("托管交易已请求。请点击继续核对并同步商品，不要重复发送。");

    } catch(e) {setPublishError(e instanceof Error ? e.message : "钱包请求失败");}
    finally {setPublishing(false);}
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
              <p className="text-sm text-white">原登记：{pendingListing.asset.name} / {pendingListing.price} TON / Escrow {pendingListing.escrowId}</p>
              <button type="button" disabled={publishing || pendingListing.step === "registration"} onClick={() => void resumeCustody(pendingListing)} className="w-full rounded-full bg-emerald-400 px-5 py-3 text-sm font-semibold text-black disabled:opacity-40">{pendingListing.transferAttemptedAt || pendingListing.step === "sync" ? "核对托管并同步商品（不重复付款）" : "核验原售价并继续 NFT 托管"}</button>
              {custodyReady && <button type="button" disabled={publishing} onClick={() => void confirmCustody()} className="w-full rounded-full bg-emerald-400 px-5 py-3 text-sm font-semibold text-black">打开 Tonkeeper 确认托管（0.2 TON，售价 {custodyReady.pending.price} TON，任何买家可购买）</button>}
              {publishError && <p className="text-sm text-red-300">{publishError}</p>}
              {registrationStatus && <p className="text-sm text-amber-200">{registrationStatus}</p>}
            </section>
          )}
          {selectedAsset && (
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
                  <span className="inline-flex items-center gap-1.5"><GramTokenMark className="h-4 w-4" />{t("Price (GRAM)", "售价（GRAM）")}</span>
                </label>
                <input
                  id="publish-price"
                  type="number"
                  min="0.000000001"
                  max="1000000000"
                  step="any"
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                  placeholder={t("Enter price in GRAM", "请输入 GRAM 售价")}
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
                  : t("Publish with on-chain escrow", "链上托管并上架")}
              </button>

              {pendingListing && (
                <button
                  type="button"
                  onClick={() => void inspectPendingRegistration(pendingListing)}
                  disabled={publishing}
                  className="w-full rounded-full border border-amber-400/30 px-5 py-3 text-sm font-medium text-amber-200 disabled:opacity-50"
                >
                  {t("Read-only check existing Escrow registration", "只读检查原 Escrow 登记（不会支付或转移 NFT）")}
                </button>
              )}

              {registrationStatus && (
                <p role="status" className="rounded-xl border border-amber-400/25 bg-amber-400/5 p-3 text-xs leading-5 text-amber-200">
                  {registrationStatus}
                </p>
              )}

              {listingMessage && (
                <p role="status" className="rounded-xl border border-white/10 bg-black/20 p-3 text-xs leading-5 text-zinc-300">
                  {listingMessage}
                </p>
              )}

              <p className="text-xs leading-5 text-zinc-500">
                {t(
                  "The listing is only published after Marketplace V2 confirms escrow registration, NFT ownership transfer, and database verification.",
                  "只有 Marketplace V2 确认托管登记、NFT 所有权转移和数据库核验后，商品才会公开上架。",
                )}
              </p>

            </section>
          )}
        </>
      )}
    </div>
  );
}

