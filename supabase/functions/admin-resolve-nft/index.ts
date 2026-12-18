import {adminNftCors,adminNftOriginAllowed,isTextCollectible,rawNftAddress} from "../_shared/admin-nft-upload-policy.ts";
import {Cell} from "@ton/core";
import {CollectibleLookupError,resolveLiveTextCollectible} from "../_shared/admin-live-collectible.ts";
import {legacyRootAccess} from "../_shared/admin-wallet-business.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const ADMIN_USER_ID = "0744f173-3f36-438f-b265-9cb3be95ad78";
type JsonObject = Record<string, unknown>;
type PortalsGift = {
  name?: string;
  tg_id?: string;
  ton_address?: string;
  photo_url?: string;
  external_collection_number?: number;
  attributes?: unknown[];
};
type TonNft = {
  address?: string;
  index?: number | string;
  collection_address?: string;
  owner_address?: string;
  init?: boolean;
  content?: JsonObject;
};
type TonNftResponse = {
  nft_items?: TonNft[];
  metadata?: Record<string, { token_info?: Array<{ name?: string; description?: string; image?: string }> }>;
};

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}


function decodeHtml(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).trim();
}

function metaContent(html: string, key: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const property = tag.match(/(?:property|name)=["']([^"']+)["']/i)?.[1]?.toLowerCase();
    if (property !== key.toLowerCase()) continue;
    const content = tag.match(/content=["']([^"']*)["']/i)?.[1];
    if (content) return decodeHtml(content);
  }
  return null;
}

function extractGiftPageFields(html: string) {
  const title = metaContent(html, "og:title") ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? null;
  const description = metaContent(html, "og:description") ?? metaContent(html, "description") ?? "";
  const image = metaContent(html, "og:image") ?? metaContent(html, "twitter:image");
  const video = metaContent(html, "og:video") ?? metaContent(html, "og:video:secure_url");
  const plain = decodeHtml(html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  const find = (label: string) => {
    const match = plain.match(new RegExp(label + "\\s*:?\\s*([^|•]{1,80}?)(?=\\s+(?:Model|Backdrop|Symbol|Quantity|Number)\\s*:?|[|•]|$)", "i"));
    return match?.[1]?.trim() ?? null;
  };
  const attributes: Record<string, string | null> = {
    model: find("Model"),
    backdrop: find("Backdrop"),
    symbol: find("Symbol"),
    quantity: find("Quantity"),
    number: find("Number"),
  };
  return {
    name: title ? decodeHtml(title).replace(/\s*[-|]\s*Telegram.*$/i, "").trim().slice(0, 256) : null,
    description: description.slice(0, 2000),
    image_url: image,
    animated_url: video,
    attributes,
    page_text: plain.slice(0, 6000),
  };
}

async function readTelegramGiftPage(slug: string) {
  const url = "https://t.me/nft/" + encodeURIComponent(slug);
  const response = await fetch(url, {
    headers: { "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en", "User-Agent": "Mozilla/5.0 (compatible; TONMarketplace/1.0)" },
    redirect: "follow",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("TELEGRAM_GIFT_PAGE_HTTP_" + response.status);
  const html = (await response.text()).slice(0, 2_000_000);
  const fields = extractGiftPageFields(html);
  if (!fields.image_url && !fields.name && !fields.description) throw new Error("TELEGRAM_GIFT_PAGE_METADATA_MISSING");
  for (const key of ["image_url", "animated_url"] as const) {
    const candidate = fields[key];
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate, url);
      if (parsed.protocol !== "https:" || !(parsed.hostname === "t.me" || parsed.hostname === "telegram.org" || parsed.hostname.endsWith(".telegram.org") || parsed.hostname.endsWith(".telesco.pe"))) {
        fields[key] = null;
      } else fields[key] = parsed.toString();
    } catch { fields[key] = null; }
  }
  return { url, ...fields };
}

function parseInput(value: string) {
  const input = value.trim();
  const link = input.match(/^https?:\/\/(?:www\.)?t\.me\/nft\/([a-zA-Z0-9_-]+)\/?$/i);
  const bareSlug = input.match(/^([a-zA-Z][a-zA-Z0-9_-]*-\d{1,12})$/)?.[1];
  const slug = link?.[1] ?? (input.startsWith("t.me/nft/") ? input.slice("t.me/nft/".length).replace(/\/$/, "") : bareSlug ?? null);
  if (slug && /^[a-zA-Z0-9_-]{3,128}$/.test(slug)) return { kind: "gift" as const, slug };
  if (/^@?[a-zA-Z][a-zA-Z0-9_]{3,31}$/.test(input)) return { kind: "username" as const, value: "@" + input.replace(/^@/, "").toLowerCase() };
  if (/^\+?888(?:[\s-]*\d){8}$/.test(input)) {
    return { kind: "phone_number" as const, value: `+${input.replace(/\D/g, "")}` };
  }
  if (/^-?[0-9]+:[0-9a-fA-F]{64}$/.test(input)) return { kind: "address" as const, value: input.toLowerCase() };
  return null;
}

async function readTonNft(address: string, apiKey: string) {
  const params = new URLSearchParams({ address, limit: "1", offset: "0" });
  const response = await fetch(`https://toncenter.com/api/v3/nft/items?${params}`, {
    headers: apiKey ? { "X-API-Key": apiKey } : {},
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`TONCENTER_HTTP_${response.status}`);
  const payload = await response.json() as TonNftResponse;
  const nft = payload.nft_items?.find((item) => typeof item.address === "string" && item.address.toLowerCase() === address.toLowerCase());
  if (!nft?.address || nft.init !== true) throw new Error("NFT_NOT_FOUND_OR_NOT_INITIALIZED");
  const itemAddress = nft.address;
  const content = nft.content ?? {};
  const tokenInfo = payload.metadata?.[itemAddress]?.token_info?.[0];
  const imageUrl = str(tokenInfo?.image) ?? str(content.image) ?? str(content.image_url);
  const name = str(tokenInfo?.name) ?? str(content.name);
  const description = str(tokenInfo?.description) ?? str(content.description) ?? "";
  return {
    address: itemAddress,
    collection_address: str(nft.collection_address),
    item_index: nft.index === undefined ? null : String(nft.index),
    owner_address: str(nft.owner_address),
    name,
    description,
    image_url: imageUrl,
    verified_on_chain: true,
  };
}

function allowedImageHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  const domains = ["telegram.org", "telesco.pe", "tonapi.io", "fragment.com", "ipfs.io", "nftstorage.link", "dweb.link", "pinata.cloud", "ton.org"];
  return host === "t.me" || host === "cloudflare-ipfs.com" || domains.some((domain) => host === domain || host.endsWith("." + domain));
}

async function storeNftImage(service: Pick<ReturnType<typeof createClient>, "storage">, source: string | null, storageKey: string): Promise<string> {
  if (!source) throw new Error("NFT_IMAGE_MISSING");
  let normalized = source.trim();
  if (normalized.startsWith("ipfs://")) normalized = "https://ipfs.io/ipfs/" + normalized.slice(7).replace("ipfs/", "");
  const sourceUrl = new URL(normalized);
  if (sourceUrl.protocol !== "https:" || !allowedImageHost(sourceUrl.hostname)) throw new Error("NFT_IMAGE_HOST_NOT_ALLOWED");
  const response = await fetch(sourceUrl, { redirect: "follow", signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("NFT_IMAGE_HTTP_" + response.status);
  const finalUrl = new URL(response.url || sourceUrl.toString());
  if (finalUrl.protocol !== "https:" || !allowedImageHost(finalUrl.hostname)) throw new Error("NFT_IMAGE_REDIRECT_NOT_ALLOWED");
  const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };
  const extension = extensions[contentType];
  if (!extension) throw new Error("NFT_IMAGE_UNSUPPORTED_CONTENT_TYPE");
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > 8 * 1024 * 1024) throw new Error("NFT_IMAGE_TOO_LARGE");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new Error("NFT_IMAGE_TOO_LARGE_OR_EMPTY");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(storageKey));
  const hash = Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, "0")).join("");
  const path = "nft/" + hash + "." + extension;
  const { error } = await service.storage.from("product-images").upload(path, bytes, { contentType, upsert: true, cacheControl: "31536000" });
  if (error) throw new Error("NFT_IMAGE_STORAGE_FAILED: " + error.message);
  return service.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const corsHeaders = adminNftCors(origin);
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
  if (!adminNftOriginAllowed(origin)) return json({ error: "ORIGIN_NOT_ALLOWED" }, 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "SERVER_CONFIG_MISSING" }, 500);

    const authorization = req.headers.get("Authorization") ?? "";
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "AUTH_REQUIRED" }, 401);

    const authClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await authClient.auth.getUser(token);
    if (authError || auth.user?.id !== ADMIN_USER_ID) return json({ error: "ADMIN_ONLY" }, 403);
    if(!await legacyRootAccess(supabaseUrl,token,true))return json({error:"ADMIN_CONFIRMATION_REQUIRED"},403);
    const service = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const body = await req.json().catch(() => null) as { identifier?: unknown } | null;
    if (!body || typeof body.identifier !== "string" || body.identifier.length > 256) {
      return json({ error: "INVALID_IDENTIFIER" }, 400);
    }
    const parsed = parseInput(body.identifier);
    if (!parsed) return json({ error: "UNSUPPORTED_IDENTIFIER", message: "请输入 @用户名、+888号码、Telegram 礼物链接/slug，或 TON NFT 原始地址。" }, 400);

    const tonApiKey = Deno.env.get("TONCENTER_API_KEY") ?? "";
    if (parsed.kind === "gift") {
      try {
        const page = await readTelegramGiftPage(parsed.slug);
        const number = parsed.slug.match(/-(\d+)$/)?.[1] ?? null;
        const storedImage = await storeNftImage(service, page.image_url, "gift:" + parsed.slug);
        return json({
          success: true,
          type: "gift",
          address: null,
          collection_address: null,
          item_index: number,
          name: page.name ?? parsed.slug,
          description: page.description,
          image_url: storedImage,
          animated_url: page.animated_url,
          telegram_url: page.url,
          telegram_name: page.name,
          attributes: page.attributes,
          metadata: { source: "telegram_web", page_text: page.page_text },
          verified_on_chain: false,
          source: "telegram_web",
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : "TELEGRAM_GIFT_PAGE_LOOKUP_FAILED";
        console.error("Telegram gift page lookup failed:", detail);
        return json({
          error: "TELEGRAM_GIFT_PAGE_LOOKUP_FAILED",
          message: "无法从 Telegram 礼物公开页面读取图片或商品资料；本次未调用 Portals API。",
          detail,
          telegram_url: "https://t.me/nft/" + parsed.slug,
        }, 502);
      }
    }

    if (parsed.kind === "username" || parsed.kind === "phone_number") {
      const { data: approved, error: approvalError } = await service
        .from("telegram_nft_collection_allowlist").select("collection_address")
        .eq("enabled", true).eq("network", "-239").eq("asset_type", parsed.kind);
      if (approvalError) return json({ error: "COLLECTION_ALLOWLIST_READ_FAILED" }, 500);
      try {
        const result = await resolveLiveTextCollectible(parsed.kind, parsed.value,
          (approved ?? []).map(row => row.collection_address), tonApiKey, fetch,
          boc => Cell.fromBase64(boc).beginParse().loadAddress().toRawString());
        return json({ ...result, image_url: null });
      } catch (error) {
        if (!(error instanceof CollectibleLookupError)) throw error;
        const messages: Record<string, string> = {
          INVALID_IDENTIFIER: "请输入有效收藏用户名或完整 +888 匿名号码（888 后八位数字）。",
          COLLECTION_ALLOWLIST_INVALID: "官方 TON 主网 Collection 配置不可用，暂不能核验。",
          NFT_IDENTIFIER_NOT_FOUND: "TON 主网公开查询未找到此标识对应的收藏 NFT。请核对标识，或输入 TON NFT 原始地址。",
          NFT_CHAIN_PROVIDER_UNAVAILABLE: "TON 主网查询服务暂时不可用，请稍后重试；无需同步商城索引。",
          NFT_CHAIN_EVIDENCE_INVALID: "链上 NFT 地址、标识、Collection、初始化状态或所有者核验未通过。",
          NFT_IDENTIFIER_AMBIGUOUS: "多个链上 NFT 匹配该标识，暂不能自动选择，请输入 TON NFT 原始地址核对。",
        };
        return json({error:error.code, message:messages[error.code]}, error.status);
      }
    }

    const chain = await readTonNft(parsed.value, tonApiKey);
    const { data: allowlist, error: allowlistError } = await service
      .from("telegram_nft_collection_allowlist")
      .select("asset_type,collection_address")
      .eq("enabled", true)
      .eq("network", "-239");
    if (allowlistError) return json({ error: "COLLECTION_ALLOWLIST_READ_FAILED" }, 500);
    const matched = (allowlist ?? []).find((row: { collection_address: string }) =>
      row.collection_address.toLowerCase() === (chain.collection_address ?? "").toLowerCase()
    );
    if (!matched) return json({ error: "COLLECTION_NOT_ALLOWLISTED", message: "NFT 存在于 TON 链上，但其 Collection 不在商城已核验的 Telegram 官方 Collection 白名单中。" }, 409);

    const textAsset = isTextCollectible(matched.asset_type);
    if (textAsset && (!rawNftAddress(chain.address) || !rawNftAddress(chain.collection_address) ||
        !rawNftAddress(chain.owner_address) || !chain.item_index || !/^\d+$/.test(chain.item_index))) {
      return json({ error: "NFT_RESOLUTION_FAILED", message: "NFT 链上地址、所有者或索引无效。" }, 409);
    }
    const storedImage = textAsset ? null : await storeNftImage(service, chain.image_url, "address:" + parsed.value);
    return json({ success: true, type: matched.asset_type, ...chain, image_url: storedImage, source: "ton_chain" });
  } catch (error) {
    console.error("admin-resolve-nft:", error);
    const message = error instanceof Error ? error.message : "UNKNOWN_ERROR";
    return json({ error: "NFT_RESOLUTION_FAILED", message: message.slice(0, 240) }, 502);
  }
});
