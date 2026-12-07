import { useRef, useState } from "react";
import { Address, beginCell, toNano } from "@ton/core";
import { useTonConnectUI } from "@tonconnect/ui-react";
import { supabase } from "../lib/supabase";
import { checkedV4Addresses } from "../lib/marketplaceV4Seller";

const ADMIN_UID = "0744f173-3f36-438f-b265-9cb3be95ad78";
type FeeState = {marketplace: string; owner: string; bps: number};

function parseBps(text: string) {
  if (!/^(?:[0-4](?:\.\d{1,2})?|5(?:\.0{1,2})?)$/.test(text.trim())) throw new Error("请输入 0%–5% 的手续费，最多两位小数。");
  const [whole, fraction = ""] = text.trim().split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

async function readFee(): Promise<FeeState> {
  const {data: auth, error: authError} = await supabase.auth.getUser();
  if (authError || auth.user?.id !== ADMIN_UID) throw new Error("请使用授权管理员账号登录。");
  const binding = checkedV4Addresses(import.meta.env.VITE_V4_MAINNET_MARKETPLACE_ADDRESS ?? "", import.meta.env.VITE_V4_MAINNET_ESCROW_ADDRESS ?? "");
  const {data, error} = await supabase.functions.invoke("marketplace-v2-state", {body:{action:"fee-settings-v4"}});
  const age = Date.now() - Date.parse(data?.observed_at ?? "");
  if (error || data?.success !== true || data.network !== "mainnet" || data.chain_version !== "v4" ||
      data.marketplace_address !== binding.marketplace || !Number.isInteger(data.fee_bps) || data.fee_bps < 0 || data.fee_bps > 500 ||
      !Number.isFinite(age) || age < -5000 || age > 15000) throw new Error("V4 手续费接口尚未开放或链上读取失败。");
  const owner = Address.parse(data.owner);
  if (owner.workChain !== 0) throw new Error("无效的合约管理员地址。");
  return {marketplace: binding.marketplace, owner: owner.toRawString(), bps:data.fee_bps};
}

export function AdminV4FeeSettings() {
  const [ui] = useTonConnectUI();
  const [current, setCurrent] = useState<FeeState | null>(null);
  const [rate, setRate] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const enabled = import.meta.env.VITE_V4_FEE_MANAGEMENT_ENABLED === "true";
  const key = current ? "ton-marketplace-v4-fee-pending:" + current.marketplace : "";
  const unresolved = () => { try { return Boolean(key && localStorage.getItem(key)); } catch { return true; } };
  async function refresh() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage("");
    try {
      const state = await readFee();
      setCurrent(state); setRate((state.bps / 100).toFixed(2));
      const k = "ton-marketplace-v4-fee-pending:" + state.marketplace;
      const raw = localStorage.getItem(k);
      if (raw) {
        const pending = JSON.parse(raw);
        if (pending.expected === state.bps) {
          localStorage.removeItem(k);
          setMessage("已读取到目标链上费率。");
        } else setMessage("上次钱包请求尚未确认，请勿重复提交。");
      }
    } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function submit() {
    if (!current || lock.current || unresolved()) return;
    lock.current = true; setBusy(true); setMessage("");
    let persisted = false;
    try {
      const next = parseBps(rate);
      const state = await readFee();
      const wallet = ui.wallet;
      if (!wallet || wallet.account.chain !== "-239" || !Address.parse(wallet.account.address).equals(Address.parse(state.owner))) throw new Error("请连接 V4 合约所有者的 TON 主网钱包。");
      if (state.bps !== current.bps || state.marketplace !== current.marketplace || state.owner !== current.owner) throw new Error("链上配置已变化，请刷新后重新确认。");
      if (next === state.bps) throw new Error("手续费未发生变化。");
      if (localStorage.getItem(key)) throw new Error("已有未确认请求。");
      const payload = beginCell().storeUint(0x71b00206,32).storeUint(state.bps,16).storeUint(next,16).endCell().toBoc().toString("base64");
      localStorage.setItem(key, JSON.stringify({expected:next})); persisted = true;
      setMessage("请在合约所有者钱包中确认手续费修改。");
      await ui.sendTransaction({network:"-239",from:wallet.account.address,validUntil:Math.floor(Date.now()/1000)+180,
        messages:[{address:Address.parse(state.marketplace).toString({bounceable:true,testOnly:false}),amount:toNano("0.05").toString(),payload}]});
      setMessage("钱包请求已发送。请刷新链上费率，确认后才视为生效。");
    } catch(e) {
      if (persisted && e instanceof Error && e.name === "UserRejectsError") localStorage.removeItem(key);
      setMessage(e instanceof Error ? e.message : String(e));
    } finally { lock.current = false; setBusy(false); }
  }
  if (!enabled) return null;
  return <section className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
    <h2 className="text-lg font-semibold text-white">NFT 交易手续费（V4）</h2>
    <p className="text-sm text-zinc-400">当前链上费率：{current ? (current.bps/100).toFixed(2)+"%" : "尚未读取"}。仅影响新创建的订单，预留金和链上网络费用不变。</p>
    <label className="block text-sm text-zinc-300">新手续费（0%–5%）
      <input type="number" min="0" max="5" step="0.01" value={rate} disabled={!current || busy || unresolved()} onChange={e=>setRate(e.target.value)} className="mt-2 w-full rounded-xl border border-white/15 bg-black/20 p-3 text-white"/>
    </label>
    <div className="flex flex-wrap gap-3">
      <button type="button" disabled={busy} onClick={()=>void refresh()} className="rounded-lg border border-white/20 px-4 py-2 text-white disabled:opacity-50">读取链上费率</button>
      <button type="button" disabled={busy || !current || unresolved()} onClick={()=>void submit()} className="rounded-lg bg-sky-500 px-4 py-2 font-semibold text-white disabled:opacity-50">钱包确认修改</button>
    </div>
    {message && <p role="status" className="text-sm text-zinc-300">{message}</p>}
    <p className="text-xs text-zinc-500">修改需要合约所有者钱包授权，交易附带 0.05 TON（不等于交易手续费）。</p>
  </section>;
}
