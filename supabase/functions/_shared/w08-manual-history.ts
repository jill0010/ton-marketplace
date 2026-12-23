// DEV compatibility port for the existing public.manual_product_orders schema.
// Use only in readSnapshot's trusted bind(). No public grants, payment data or writes.
import type {readStorefront} from "./w08-storefront-read.ts"
import {isOrderOwnedByVerifiedWallet} from "../verify-manual-product-payment/shared/order-identity.ts"
import {orderSummary,type OrderSummary} from "../../../src/lib/unified-storefront.ts"

type Inputs=Parameters<typeof readStorefront>[1]
type RecordFromDb=OrderSummary & {buyer_user_id:string;buyer_wallet_raw:string}
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

// UUID order IDs only. Existing order_no is not an authorization credential.
// Do not derive the historical version from today's public.products row.
export function manualHistory(query:Inputs["query"]):Inputs["legacyOrders"] {
  return async(buyer,id)=>{
    if(!uuid.test(buyer.userId) || !/^0:[a-f0-9]{64}$/.test(buyer.walletAddress) ||
       /^0:0+$/.test(buyer.walletAddress)) throw Error("Invalid buyer")
    if(id!==null && !uuid.test(id)) return []
    const rows=await query(`SELECT jsonb_build_object(
      'orderId',m.id,'productId',m.product_id,'version',NULL,
      'createdAt',floor(extract(epoch FROM m.created_at))::bigint,
      'currency',m.currency,'grossNano',trim_scale(m.amount::numeric*1000000000)::text,
      'buyer_user_id',m.buyer_user_id,'buyer_wallet_raw',m.buyer_wallet_raw,
      'state',CASE
        WHEN m.status='awaiting_payment' AND m.expires_at>statement_timestamp() THEN 'awaiting'
        WHEN m.status IN ('payment_confirmed','delivery_pending') THEN 'paid'
        WHEN m.status IN ('delivered','cancelled','refunded') THEN m.status
        ELSE 'review' END) AS item
      FROM public.manual_product_orders m
      WHERE m.buyer_user_id=$1::uuid AND m.buyer_wallet_raw=$2::text
        AND ($3::uuid IS NULL OR m.id=$3::uuid)
      ORDER BY m.created_at DESC,m.id`,[buyer.userId,buyer.walletAddress,id])
    return rows.map(({item})=>{
      const row=item as RecordFromDb
      if(!isOrderOwnedByVerifiedWallet(row,buyer) || !uuid.test(row.orderId) ||
         !uuid.test(row.productId) || row.version!==null || (id!==null && row.orderId!==id))
        throw Error("Manual order scope")
      return {...orderSummary(row,true),buyer_user_id:buyer.userId,buyer_wallet_raw:buyer.walletAddress}
    })
  }
}
