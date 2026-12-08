// Pure validation of the narrowly scoped non-bounceable uninitialized-account receipt.
// The caller also binds transaction hash, account, sender, memo and payment window.
function uint(value: unknown): bigint | null {
  if (typeof value === "number" && (!Number.isSafeInteger(value) || value < 0)) return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  return /^\d+$/.test(String(value)) ? BigInt(String(value)) : null;
}
export function isCreditedUninitializedReceipt(tx: any, amount: bigint, center: Record<string, unknown>): boolean {
  const fee = uint(tx?.total_fees);
  const balance = uint(tx?.end_balance);
  const storage = tx?.storage_phase;
  const storageFee = storage == null ? 0n : uint(storage.fees_collected);
  if (amount <= 0n || fee === null || storageFee === null || fee !== storageFee ||
      fee >= amount || uint(center.fee) !== fee ||
      uint(center.storage_fee) !== fee || uint(center.other_fee) !== 0n ||
      (storage != null && (storage.status_change !== "acst_unchanged" ||
        (storage.fees_due != null && uint(storage.fees_due) !== 0n)))) return false;
  return tx?.success === true && tx?.aborted === true && tx?.destroyed === false &&
    tx.in_msg?.bounce === false && tx.in_msg?.bounced === false &&
    ["nonexist","uninit"].includes(tx.orig_status) && tx.end_status === "uninit" &&
    tx.compute_phase?.skipped === true && tx.compute_phase?.skip_reason === "cskip_no_state" &&
    Array.isArray(tx.out_msgs) && tx.out_msgs.length === 0 &&
    uint(tx.in_msg.value) === amount && uint(tx.credit_phase?.credit) === amount &&
    uint(tx.credit_phase?.fees_collected) === 0n &&
    balance !== null && balance >= amount - fee;
}
