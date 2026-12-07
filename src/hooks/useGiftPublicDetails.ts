import { useEffect, useRef, useState } from "react"
import { supabase } from "../lib/supabase"

export type GiftHistoryRow = { id: string; address: string; timestamp: number | null; dateLabel: string | null; amount: string | null; kind: "sale" | "transfer"; source: "toncenter" | "fragment" }
type GiftData = { owner: string | null; ownerAddress?: string | null; ownerSource: "tonapi" | "toncenter" | "telegram" | "fragment" | null; attributes?: Record<string, string>; nftAddress?: string | null; issued: string | null; history: GiftHistoryRow[]; nextOffset: number | null; historyStatus: "available" | "unavailable" | "no_public_chain"; historySource: "toncenter" | "fragment" | null; fragmentUrl: string | null }
const cache = new Map<string, { expires: number; data: GiftData }>()
async function readGift(id: string, offset: number): Promise<GiftData> {
  const key = id + ":" + offset
  const hit = cache.get(key)
  if (hit && hit.expires > Date.now()) return hit.data
  const { data, error } = await supabase.functions.invoke<GiftData>("gift-public-details", { body: { productId: id, offset } })
  if (error || !data || !Array.isArray(data.history)) throw new Error("Gift details unavailable")
  if (cache.size >= 100) { const first = cache.keys().next().value; if (first !== undefined) cache.delete(first) }
  cache.set(key, { expires: Date.now() + 60000, data })
  return data
}
export function useGiftPublicDetails(id: string | null) {
  const [state, setState] = useState<{ id: string; data: GiftData | null; busy: boolean; error: boolean } | null>(null)
  const epoch = useRef(0)
  useEffect(() => {
    const current = ++epoch.current
    if (!id) return
    setState({ id, data: null, busy: true, error: false })
    void readGift(id, 0).then(data => {
      if (epoch.current === current) setState({ id, data, busy: false, error: false })
    }).catch(() => { if (epoch.current === current) setState({ id, data: null, busy: false, error: true }) })
    return () => { epoch.current++ }
  }, [id])
  const view = state?.id === id ? state : null
  async function loadMore() {
    if (!id || !view || view.busy || !view.data || view.data.nextOffset === null) return
    const current = epoch.current, previous = view.data
    setState({ id, data: previous, busy: true, error: false })
    try {
      const page = await readGift(id, previous.nextOffset!)
      if (epoch.current !== current) return
      if (page.historySource !== previous.historySource || page.historyStatus !== "available") throw new Error("History temporarily unavailable")
      const unique = new Map(previous.history.map(row => [row.id, row]))
      for (const row of page.history) unique.set(row.id, row)
      setState({ id, data: { ...previous, history: [...unique.values()], nextOffset: page.nextOffset }, busy: false, error: false })
    } catch {
      if (epoch.current === current) setState({ id, data: previous, busy: false, error: true })
    }
  }
  return { data: view?.data ?? null, busy: !!id && (!view || view.busy), error: view?.error ?? false, loadMore }
}
