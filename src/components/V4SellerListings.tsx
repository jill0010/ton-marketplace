import { useEffect, useRef, useState } from "react";
import { Address, fromNano } from "@ton/core";
import { useTonConnectUI } from "@tonconnect/ui-react";
import { anonymousSupabase, ensureAnonymousSession } from "../lib/supabase";
import { useVerifiedTonWallet } from "../hooks/useVerifiedTonWallet";
import { useLanguage } from "../lib/useLanguage";
import { availableSellerActions, checkedV4Addresses, newV4RecoveryQuery, prepareV4SellerAction, type SellerActionV4, type SellerListingV4 } from "../lib/marketplaceV4Seller";

export function V4SellerListings() {
  const { t } = useLanguage();
  const [ui] = useTonConnectUI();
  const { walletAddress, isWalletVerified, connectAndVerifyWallet, verifying, connecting } = useVerifiedTonWallet();
  const enabled = import.meta.env.VITE_V4_SELLER_MANAGEMENT_ENABLED === "true";
  const [rows, setRows] = useState<SellerListingV4[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [dialog, setDialog] = useState<{ row: SellerListingV4; action: SellerActionV4 } | null>(null);
  const [price, setPrice] = useState("");
  const generation = useRef(0);
  const lock = useRef(false);
  const uncertain = useRef(new Set<string>());
  useEffect(() => {
    generation.current++;
    setRows([]); setCursor(null); setLoaded(false); setDialog(null); setMessage("");
    return () => { generation.current++; };
  }, [walletAddress]);

  async function read(seller: string, options: {cursor?: string; product_id?: string} = {}) {
    const binding = checkedV4Addresses(import.meta.env.VITE_V4_MAINNET_MARKETPLACE_ADDRESS ?? "",
      import.meta.env.VITE_V4_MAINNET_ESCROW_ADDRESS ?? "");
    await ensureAnonymousSession();
    const { data, error } = await anonymousSupabase.functions.invoke("marketplace-v2-state", {
      body: {action: "seller-listing-v4", wallet_address: seller, ...options},
    });
    const age = Date.now() - Date.parse(data?.observed_at ?? "");
    if (error || data?.success !== true || data.network !== "mainnet" || data.chain_version !== "v4" ||
        data.marketplace_address !== binding.marketplace || data.escrow_address !== binding.escrow ||
        data.seller !== Address.parse(seller).toRawString() || !Number.isFinite(age) || age < -5000 || age > 15000 ||
        !Array.isArray(data.listings) || data.listings.length > 6 ||
        (data.next_cursor !== null && (typeof data.next_cursor !== "string" || !/^[1-9][0-9]{0,19}$/.test(data.next_cursor)))) {
      throw new Error(t("V4 listing service is unavailable or not released.", "V4 商品管理接口尚未开放或暂不可用。"));
    }
    const listings: SellerListingV4[] = data.listings;
    for (const row of listings) {
      if (row.seller !== data.seller || Address.parse(row.nft_item).workChain !== 0 ||
          !/^[1-9][0-9]{0,19}$/.test(row.product_id) || !/^[1-9][0-9]{0,36}$/.test(row.price_nano) ||
          !Number.isInteger(row.product_status) || (row.escrow_status !== null && !Number.isInteger(row.escrow_status))) {
        throw new Error("Invalid seller listing response");
      }
    }
    return { ...binding, listings, cursor: data.next_cursor as string | null };
  }

  async function load(more = false) {
    const wallet = ui.wallet;
    if (lock.current || !wallet || wallet.account.chain !== "-239") return;
    lock.current = true; setBusy(true); setMessage("");
    const run = generation.current;
    try {
      const result = await read(wallet.account.address, more && cursor ? {cursor} : {});
      if (run !== generation.current || ui.wallet?.account.address !== wallet.account.address) return;
      setRows(prev => more ? [...prev, ...result.listings.filter(x => !prev.some(y => y.product_id === x.product_id))] : result.listings);
      setCursor(result.cursor); setLoaded(true);
    } catch (e) { if (run === generation.current) setMessage(e instanceof Error ? e.message : String(e)); }
    finally { lock.current = false; setBusy(false); }
  }

  function open(row: SellerListingV4, action: SellerActionV4) {
    if (lock.current || uncertain.current.has(row.product_id)) return;
    setPrice(fromNano(BigInt(row.price_nano))); setMessage(""); setDialog({row, action});
  }

  async function submit() {
    const wallet = ui.wallet, intent = dialog;
    if (!intent || !wallet || lock.current || wallet.account.chain !== "-239" || !isWalletVerified ||
        uncertain.current.has(intent.row.product_id)) return;
    lock.current = true; setBusy(true); setMessage("");
    const run = generation.current;
    try {
      await ensureAnonymousSession();
      const proof = await anonymousSupabase.functions.invoke("ton-proof-status", {body: {}});
      if (proof.error || proof.data?.success !== true || proof.data?.verified !== true || proof.data.network !== "-239" ||
          !Address.parse(proof.data.address).equals(Address.parse(wallet.account.address))) throw new Error(t("Verify the connected wallet first.", "请先完成当前钱包验证。"));
      const current = await read(wallet.account.address, {product_id: intent.row.product_id});
      const row = current.listings[0];
      if (!row || current.listings.length !== 1 || row.product_id !== intent.row.product_id ||
          row.nft_item !== intent.row.nft_item || row.query_id !== intent.row.query_id ||
          row.escrow_id !== intent.row.escrow_id || row.price_nano !== intent.row.price_nano ||
          row.product_status !== intent.row.product_status || row.escrow_status !== intent.row.escrow_status ||
          generation.current !== run || ui.wallet?.account.address !== wallet.account.address ||
          ui.wallet?.account.chain !== "-239") throw new Error(t("Listing changed. Refresh before confirming.", "链上商品状态已变化，请刷新后重新确认。"));
      const tx = prepareV4SellerAction({...current, listing: row, wallet: wallet.account.address,
        chain: wallet.account.chain, action: intent.action, newPrice: price, recoveryQuery: newV4RecoveryQuery()});
      // Wallet acknowledgement is NOT a successful on-chain operation.
      // Mark the request before opening the wallet; never auto-resubmit.
      uncertain.current.add(row.product_id);
      setMessage(t("Confirm the transaction in your wallet.", "请在钱包中确认交易。"));
      await ui.sendTransaction({validUntil: Math.floor(Date.now()/1000) + 180, network: "-239",
        from: wallet.account.address, messages: [tx]});
      if (run === generation.current) {
        setDialog(null);
        setMessage(t("Wallet request sent. Check the chain state before another action.", "钱包请求已发送，请查询链上状态确认结果，不会自动重复提交。"));
      }
    } catch (e) {
      if (run === generation.current) {
        if (e instanceof Error && e.name === "UserRejectsError") uncertain.current.delete(intent.row.product_id);
        setMessage(e instanceof Error ? e.message : String(e));
      }
    } finally { lock.current = false; setBusy(false); }
  }

  async function check(row: SellerListingV4) {
    const wallet = ui.wallet;
    if (!wallet || lock.current) return;
    lock.current = true; setBusy(true);
    const run = generation.current;
    try {
      const result = await read(wallet.account.address, {product_id: row.product_id});
      if (run !== generation.current || ui.wallet?.account.address !== wallet.account.address) return;
      const next = result.listings[0];
      if (!next || next.product_id !== row.product_id || next.nft_item !== row.nft_item ||
          next.query_id !== row.query_id) throw new Error("Listing identity changed");
      const changed = next.price_nano !== row.price_nano || next.product_status !== row.product_status || next.escrow_status !== row.escrow_status;
      if (changed) uncertain.current.delete(row.product_id);
      setRows(prev => prev.map(x => x.product_id === row.product_id ? next : x));
      setDialog(null);
      setMessage(changed ? t("Updated on-chain state observed. Catalog sync is separate.", "已读取更新后的链上状态，商城同步独立处理。") :
        t("No state change observed yet. Do not repeat an uncertain transaction.", "暂未观察到状态变化，请勿重复发送结果不明确的交易。"));
    } catch (e) { if (run === generation.current) setMessage(e instanceof Error ? e.message : String(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  if (!enabled || !walletAddress) return null;
  const label = (a: SellerActionV4) => a === "price" ? t("Change price", "修改售价") : a === "cancel" ? t("Cancel registration", "取消登记") : a === "withdraw" ? t("Delist and return NFT", "下架并取回 NFT") : t("Recover NFT", "找回 NFT");
  return <section className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold text-white">{t("My listings", "我的商品")}</h2>
      <button type="button" disabled={busy} onClick={() => void load()} className="rounded-lg bg-[#4488cd] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{loaded ? t("Refresh listings", "刷新商品") : t("Load listings", "读取商品")}</button>
    </div>
    {message && <p role="status" className="text-sm text-zinc-300">{message}</p>}
    {!isWalletVerified && <button type="button" disabled={connecting || verifying || busy} onClick={() => void connectAndVerifyWallet()} className="text-sm text-sky-400">{t("Verify wallet to manage listings", "验证钱包后管理商品")}</button>}
    {loaded && rows.length === 0 && <p className="text-sm text-zinc-400">{cursor ? t("No matching listings on this page. Load earlier listings.", "本页没有属于你的商品，可继续读取较早商品。") : t("No manageable listings found.", "没有可管理的商品。")}</p>}
    {rows.map(row => <article key={row.product_id} className="space-y-2 rounded-xl border border-white/10 p-4">
      <p className="text-sm font-semibold text-white">#{row.product_id} · {fromNano(BigInt(row.price_nano))} TON</p>
      <p className="break-all text-xs text-zinc-400">{row.nft_item}</p>
      <p className="text-sm text-zinc-400">{row.product_status === 1 ? t("Pending custody", "待托管") : row.product_status === 2 ? t("Listed", "已上架") : row.product_status === 7 ? t("Cancelling", "取消处理中") : row.product_status === 6 ? t("Return pending", "待退回") : row.escrow_status === 7 ? t("Recovery available", "可找回") : t("Closed / processing", "已关闭 / 处理中")}</p>
      <div className="flex flex-wrap gap-2">
        {availableSellerActions(row).map(a => <button key={a} type="button" disabled={busy || !isWalletVerified || uncertain.current.has(row.product_id)} onClick={() => open(row,a)} className="rounded-lg bg-[#4488cd] px-3 py-2 text-sm text-white disabled:opacity-50">{label(a)}</button>)}
        <button type="button" disabled={busy} onClick={() => void check(row)} className="rounded-lg border border-white/15 px-3 py-2 text-sm text-zinc-200">{t("Check status", "查询状态")}</button>
      </div>
    </article>)}
    {cursor && <button type="button" disabled={busy} onClick={() => void load(true)} className="text-sm text-sky-400">{t("Load earlier listings", "读取较早商品")}</button>}
    {dialog && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="v4-seller-title" className="w-full max-w-[416px] space-y-4 rounded-2xl bg-[#222c35] p-6">
        <h3 id="v4-seller-title" className="text-center text-xl font-semibold text-white">{label(dialog.action)}</h3>
        <p className="break-all text-center text-sm text-zinc-400">#{dialog.row.product_id} · {dialog.row.nft_item}</p>
        {dialog.action === "price" ? <label className="block text-sm text-zinc-200">{t("New price (TON)", "新售价（TON）")}<input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} disabled={busy} className="mt-2 w-full rounded-lg bg-[#151c24] p-3 text-white"/></label> : <p className="text-sm text-zinc-300">{t("Only the original seller can authorize this request. NFT return is confirmed by the chain.", "仅原卖家可授权此操作，NFT 退回以链上确认为准。")}</p>}
        <p className="text-xs text-zinc-400">{t("Wallet message value: ", "钱包交易附带金额：")}{dialog.action === "price" ? "0.05" : "0.2"} TON</p>
        {message && <p role="status" className="text-sm text-zinc-300">{message}</p>}
        <button type="button" disabled={busy || uncertain.current.has(dialog.row.product_id)} onClick={() => void submit()} className="w-full rounded-lg bg-[#4488cd] p-3 font-semibold text-white disabled:opacity-50">{busy ? t("Processing…", "正在处理…") : t("Confirm in wallet", "钱包确认")}</button>
        <button type="button" disabled={busy} onClick={() => setDialog(null)} className="w-full text-sm text-zinc-300">{t("Close", "关闭")}</button>
      </section>
    </div>}
  </section>;
}
