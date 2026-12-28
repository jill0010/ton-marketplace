// Read-only corroboration, never authority to sign, refund or edit an order.
// An elapsed browser timer or an empty RPC result is insufficient. Require a
// fresh account head AND a matching last transaction strictly before this
// request. Any intervening activity (even unrelated) keeps the lock.
export async function inactiveWalletWindow(seller:string, attempted:unknown, validUntil:unknown, key:string|undefined, anchor:unknown) {
  if (!Number.isSafeInteger(attempted) || !Number.isSafeInteger(validUntil) || !key) return false;
  if (!Number.isSafeInteger(anchor) || Number(anchor)<=0 || Number(anchor)>Number(attempted)) return false;
  const start = Math.floor(Number(attempted)/1000), expiry = Number(validUntil);
  const now = Math.floor(Date.now()/1000);
  if (start < 1 || Math.abs(expiry-start-300)>2 || now < Math.max(start+300,expiry)+300) return false;
  async function read(method:string, extra:string) {
    const url = "https://toncenter.com/api/v2/"+method+"?address="+encodeURIComponent(seller)+extra;
    const r=await fetch(url,{headers:{"X-API-Key":key!},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
    if (!r.ok) return null;
    const body=await r.json();
    return body?.ok===true ? body.result : null;
  }
  try {
    const account=await read("getAddressInformation","");
    const head=account?.last_transaction_id;
    if (account?.state!=="active" || !Number.isSafeInteger(account.sync_utime) ||
        account.sync_utime<now-60 || account.sync_utime>now+5 || account.sync_utime<expiry+240 ||
        typeof head?.lt!=="string" || !/^[1-9]\d{0,19}$/.test(head.lt) ||
        typeof head.hash!=="string" || !/^[A-Za-z0-9+/]{43}=$/.test(head.hash)) return false;
    const rows=await read("getTransactions","&limit=1");
    const tx=Array.isArray(rows)&&rows.length===1 ? rows[0] : null;
    return tx?.transaction_id?.lt===head.lt && tx.transaction_id.hash===head.hash &&
      Number.isSafeInteger(tx.utime) && tx.utime>0 && tx.utime<Math.min(start-30, Math.floor(Number(anchor)/1000));
  } catch { return false; }
}
