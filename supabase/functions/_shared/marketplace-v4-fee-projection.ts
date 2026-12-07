// Pure V4 projection arithmetic. This is not a finality proof or a signing gate.
export function v4FeeAmounts(grossNano: string, feeBps: number) {
  if (!/^[1-9][0-9]{0,36}$/.test(grossNano) || !Number.isInteger(feeBps) || feeBps < 0 || feeBps > 500) throw Error("Invalid V4 gross or fee rate");
  const gross = BigInt(grossNano);
  if (gross >= (1n << 120n) || gross + 200000000n >= (1n << 120n)) throw Error("V4 gross outside coin range");
  const platform = gross * BigInt(feeBps) / 10000n;
  return { grossNano, feeBps, platformFeeNano: platform.toString(), sellerProceedsNano: (gross-platform).toString(),
    reserveNano: "200000000", totalNano: (gross+200000000n).toString() };
}
export function validateV4FeeSnapshot(snapshot: {
  grossNano: string; feeBps: number; feeRoundingVersion: number; platformFeeNano: string;
  sellerProceedsNano: string; processingReserveNano: string;
}) {
  const amounts = v4FeeAmounts(snapshot.grossNano, snapshot.feeBps);
  if (snapshot.feeRoundingVersion !== 1 || snapshot.processingReserveNano !== amounts.reserveNano ||
      snapshot.platformFeeNano !== amounts.platformFeeNano || snapshot.sellerProceedsNano !== amounts.sellerProceedsNano)
    throw Error("V4 immutable fee snapshot does not reconcile");
  // Zero-rounded liabilities need authenticated order state evidence, not a fabricated receipt.
  return {...amounts, platformReceiptRequired: amounts.platformFeeNano !== "0", mayFinalize: false as const};
}
export function catalogMutation(row: {status: string; price: string}, chain: {
  product_status: number; escrow_status: number | null; has_order: boolean; price_nano: string;
}) {
  if (row.status !== "listed" || chain.has_order !== false) return null;
  if (chain.product_status === 2 && chain.escrow_status === 1) {
    const gross = BigInt(v4FeeAmounts(chain.price_nano, 0).grossNano);
    const price = (gross / 1000000000n).toString() + "." + (gross % 1000000000n).toString().padStart(9,"0");
    return {price, chain_status: "escrowed"};
  }
  // Status 5 with no order is a seller cancellation. Pending returns are
  // not marked as completed; no historical row is reopened or deleted.
  if (chain.product_status === 5 && [5,6,7,8].includes(chain.escrow_status ?? -1))
    return {status: "delisted", chain_status: "delisted"};
  return null;
}
