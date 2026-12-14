import { useState } from "react";
import { inspectV3TestnetNftCustody, inspectV3TestnetAssetProductBinding, readV3TestnetMarketplaceEscrow } from "../lib/marketplaceV3TestnetReadonly";
import { inspectMarketplaceV3TestnetProduct, type V3TestnetDiagnostic } from "../lib/marketplaceV3TestnetDiagnostics";

export function MarketplaceV3DiagnosticsPage() {
  const [productId, setProductId] = useState("4");
  const [busy, setBusy] = useState(false);
  const [nftAddress, setNftAddress] = useState("");
  const [escrowAddress, setEscrowAddress] = useState("");
  const [custodyBusy, setCustodyBusy] = useState(false);
  const [custodyResult, setCustodyResult] = useState<Awaited<ReturnType<typeof inspectV3TestnetNftCustody>> | null>(null);
  const [custodyError, setCustodyError] = useState("");
  const [listingBinding, setListingBinding] = useState<boolean | null>(null);
  async function inspectCustody() {
    if (custodyBusy) return;
    setCustodyBusy(true);
    setCustodyError("");
    setEscrowAddress("");
    setCustodyResult(null);
    setListingBinding(null);
    try {
      if (!/^[1-9][0-9]{0,19}$/.test(productId) || BigInt(productId) > 0xffff_ffff_ffff_ffffn) {
        throw new Error("请输入有效的正整数商品编号。");
      }
      const listing = await inspectMarketplaceV3TestnetProduct(BigInt(productId));
      setResult(listing);
      if (listing.status !== 2n || !listing.escrowConfigured || !listing.treasuryConfigured || !listing.coordinatorConfigured || listing.existingOrderId !== null) {
        throw new Error("该商品不满足有效上架条件");
      }
      const assetBinding = await inspectV3TestnetAssetProductBinding(nftAddress.trim(), BigInt(productId));
      setListingBinding(assetBinding.bindingMatches);
      if (!assetBinding.bindingMatches) throw new Error("NFT 与商品上架记录不匹配");
      const binding = await readV3TestnetMarketplaceEscrow();
      if (binding.marketplaceAddress !== listing.marketplaceAddress) throw new Error("商城合约绑定不匹配");
      setEscrowAddress(binding.escrowAddress);
      const custody = await inspectV3TestnetNftCustody(nftAddress.trim(), binding.escrowAddress);
      if (!custody.custodyMatches) throw new Error("NFT 不属于预期托管合约");
      const observed = [listing.observedAt, assetBinding.observedAt, binding.observedAt, custody.observedAt].map(Date.parse);
      if (observed.some((time) => !Number.isFinite(time)) ||
          Math.max(...observed) - Math.min(...observed) > 5000) {
        throw new Error("商城、资产与 NFT 的观察时间不一致");
      }
      const [finalListing, finalAssetBinding, finalEscrowBinding] = await Promise.all([
        inspectMarketplaceV3TestnetProduct(BigInt(productId)),
        inspectV3TestnetAssetProductBinding(nftAddress.trim(), BigInt(productId)),
        readV3TestnetMarketplaceEscrow(),
      ]);
      const finalObserved = [finalListing.observedAt, finalAssetBinding.observedAt, finalEscrowBinding.observedAt].map(Date.parse);
      if (finalObserved.some((time) => !Number.isFinite(time)) ||
          Math.max(...finalObserved) - Math.min(...finalObserved) > 5000 ||
          Date.now() - Math.min(...finalObserved) > 15000) {
        throw new Error("最终绑定观察已过期或不一致");
      }
      if (finalListing.marketplaceAddress !== listing.marketplaceAddress ||
          finalListing.status !== 2n || finalListing.productQueryId !== listing.productQueryId ||
          finalListing.escrowId !== listing.escrowId ||
          finalListing.existingOrderId !== null ||
          !finalAssetBinding.bindingMatches ||
          finalEscrowBinding.marketplaceAddress !== listing.marketplaceAddress ||
          finalEscrowBinding.escrowAddress !== binding.escrowAddress) {
        throw new Error("核验期间商品状态发生变化");
      }
      setCustodyResult(custody);
      setResult(finalListing);
    } catch (cause) {
      setCustodyResult(null);
      setListingBinding(null);
      setCustodyError(cause instanceof Error ? cause.message : "NFT 托管查询失败");
    } finally {
      setCustodyBusy(false);
    }
  }
  const [result, setResult] = useState<V3TestnetDiagnostic | null>(null);
  const [error, setError] = useState("");
  async function inspect() {
    if (busy) return;
    setBusy(true);
    setError("");
    setCustodyResult(null);
    setListingBinding(null);
    setEscrowAddress("");
    setResult(null);
    try {
      if (!/^[1-9][0-9]{0,19}$/.test(productId) || BigInt(productId) > 0xffff_ffff_ffff_ffffn) {
        throw new Error("请输入有效的正整数商品编号。");
      }
      setResult(await inspectMarketplaceV3TestnetProduct(BigInt(productId)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "测试网查询失败");
    } finally {
      setBusy(false);
    }
  }
  return <main className="w-full max-w-6xl space-y-3 text-zinc-100">
    <h1 className="text-2xl font-semibold">Marketplace V3 · 测试网诊断</h1>
    <p className="mt-3 text-sm text-sky-300">测试网商品 4 / 订单 3 已结算，禁止再次购买或结算。历史凭证：GitHub Actions #42480145497。</p>
    <p className="mt-3 text-sm text-amber-300">仅供只读核查。本页面不会授权购买或转移资金。链上读取结果不是原子快照或 NFT 托管证明。</p>
    <form className="mt-6 flex flex-wrap gap-3" onSubmit={(event) => { event.preventDefault(); void inspect(); }}>
      <label className="flex flex-col gap-1 text-sm">链上商品编号
        <input className="rounded border border-zinc-600 bg-zinc-900 p-2" value={productId} onChange={(event) => { setProductId(event.target.value); setResult(null); setCustodyResult(null); setListingBinding(null); setEscrowAddress(""); setCustodyError(""); }} />
      </label>
      <button type="submit" disabled={busy} className="self-end rounded bg-blue-600 px-4 py-2 disabled:opacity-50">{busy ? "正在读取测试网…" : "查询测试网"}</button>
    </form>
    <section className="mt-8 rounded border border-zinc-700 p-4">
      <h2 className="font-semibold">NFT 托管核验（仅测试网）</h2>
      <p className="mt-2 text-sm text-amber-300">输入 NFT 地址及上方链上商品编号。核查有效上架和 NFT 商品绑定，再读取商城合约中的预期托管地址。结果仅供查询，不授予购买权限。</p>
      <form className="mt-4 flex flex-wrap gap-3" onSubmit={(event) => { event.preventDefault(); void inspectCustody(); }}>
        <label className="flex flex-col gap-1 text-sm">NFT 地址
          <input className="rounded border border-zinc-600 bg-zinc-900 p-2" value={nftAddress} onChange={(event) => { setNftAddress(event.target.value); setCustodyResult(null); setListingBinding(null); setEscrowAddress(""); setResult(null); setCustodyError(""); }} />
        </label>
        <span className="self-end text-xs text-zinc-400">商城托管合约： {escrowAddress || "核查时读取"}</span>
        <button type="submit" disabled={custodyBusy || !nftAddress.trim()} className="self-end rounded bg-blue-600 px-4 py-2 disabled:opacity-50">{custodyBusy ? "正在读取 NFT…" : "核查 NFT 所有者"}</button>
      </form>
      {custodyError && <div role="alert" className="mt-3 text-sm text-red-300">NFT 托管核验未成功。<details className="mt-2"><summary>技术详情</summary>{custodyError}</details></div>}
      {listingBinding !== null && <p className="mt-3 text-sm">NFT 与商品匹配： {listingBinding?"是":"否"}</p>}
      {custodyResult && <dl className="mt-3 space-y-2 break-all text-sm">
        <div><dt className="text-zinc-400">NFT 所有者</dt><dd>{custodyResult.ownerAddress}</dd></div>
        <div><dt className="text-zinc-400">预期托管地址</dt><dd>{custodyResult.escrowAddress}</dd></div>
        <div><dt className="text-zinc-400">所有者与预期托管地址匹配</dt><dd>{custodyResult.custodyMatches?"是":"否"}</dd></div>
        <div><dt className="text-zinc-400">观察时间</dt><dd>{custodyResult.observedAt}</dd></div>
        <div><dt className="text-zinc-400">购买授权</dt><dd>未授予</dd></div>
      </dl>}
    </section>
    {error && <p role="alert" className="mt-5 text-sm text-red-300">链上 RPC 核验失败： {error}</p>}
    {result && <section className="mt-6 rounded border border-zinc-700 bg-zinc-900 p-4">
      <p className="font-medium text-amber-300">购买授权: 未授予</p>
      <dl className="mt-3 grid grid-cols-1 gap-2 break-all text-sm sm:grid-cols-2">
        {([
          ["合约", result.marketplaceAddress],
          ["商品编号", result.productId.toString()],
          ["数据结构版本", result.schemaVersion.toString()],
          ["下一订单编号（链上）", result.nextOrderId.toString()],
          ["下一商品编号（链上）", result.nextProductId.toString()],
          ["下一查询编号（链上）", result.nextQueryId.toString()],
          ["固定商品查询编号", result.productQueryId?.toString() ?? "无"],
          ["商品状态码", result.status?.toString() ?? "无"],
          ["状态说明", result.status === 2n ? "已上架" : result.status === 3n ? "购买已记录（结算未核实）" : result.status === 5n || result.status === 6n ? "退款或取消状态" : result.status === 1n ? "等待上架" : "不可用"],
          ["托管编号", result.escrowId?.toString() ?? "无"],
          ["已有订单", result.existingOrderId?.toString() ?? "无"],
          ["预留金状态（链上）", result.reserveStatus?.toString() ?? "未绑定"],
          ["预留金状态说明", result.reserveStatus === 0n ? "未发现预留金绑定" : result.reserveStatus === 1n ? "等待分配预留金" : result.reserveStatus === 2n ? "已分配金库，结算未证明" : result.reserveStatus === 3n ? "预留金分配失败，已启动退款流程" : "无关联订单"],
          ["托管配置", result.escrowConfigured?"已配置":"未配置"],
          ["金库配置", result.treasuryConfigured?"已配置":"未配置"],
          ["协调器配置", result.coordinatorConfigured?"已配置":"未配置"],
          ["观察时间", result.observedAt],
        ] as const).map(([name, value]) => <div key={name}><dt className="text-zinc-400">{name}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>}
  </main>;
}
