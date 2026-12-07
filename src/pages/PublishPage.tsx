import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { TonConnectButton } from "@tonconnect/ui-react";
import { anonymousSupabase, ensureAnonymousSession } from "../lib/supabase.ts";
import { useLanguage } from "../lib/useLanguage.ts";
import { useVerifiedTonWallet } from "../hooks/useVerifiedTonWallet.ts";
import { useNftListing, type ListingNftAsset as NftAsset } from "../hooks/useNftListing.ts";

export function PublishPage() {
  const { t } = useLanguage();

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
  const [assetsPartial, setAssetsPartial] = useState(false);
  const [selectedAddress, setSelectedAddress] = useState("");
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetsError, setAssetsError] = useState("");
  const [price, setPrice] = useState(requestedPrice ?? "");
  const [description, setDescription] = useState("");
  const assetsRequestRef = useRef(0);
  const { publishing, publishError, listingMessage, registrationStatus, getPendingListing, handlePublish: startListing, continueListing } = useNftListing(refreshAssets);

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
      setAssetsPartial(false);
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
          setAssetsPartial(data.partial === true || data.authorization_unavailable === true);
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
      setAssetsPartial(false);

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
          setAssetsPartial(data.partial === true || data.authorization_unavailable === true);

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
    if (!selectedAsset || !validPrice) return;
    await startListing(selectedAsset, price, description);
  }

  let pendingListing = null;
  if (selectedAsset && walletVerification) {
    try { pendingListing = getPendingListing(walletVerification.address, selectedAsset.address); } catch { /* starting a listing fails closed on invalid storage */ }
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
            {assetsPartial && <p role="status" className="text-sm text-amber-300">{t("Some assets or authorization states could not be verified temporarily. Refresh to retry.", "部分资产或授权状态暂时无法核验，请刷新后重试。")}</p>}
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
                  selectedAsset.collection_authorized !== true}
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

