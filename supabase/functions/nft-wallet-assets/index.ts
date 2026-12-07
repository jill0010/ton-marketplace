import { createClient } from "@supabase/supabase-js";
import { normalizeTonAddress } from "./shared/ton-address.ts";
import {
  type AddressBookEntry,
  type AddressMetadata,
  type AllowlistRow,
  buildAllowedCollections,
  getAddressMetadata,
  hasTeleitemInterface,
  isVerifiedMetadata,
  isWalletOwner,
  type TokenInfo,
} from "./shared/telegram-nft-validation.ts";
import { tonCenterGet } from "./shared/toncenter.ts";
import { handleCors, jsonResponse } from "./shared/http.ts";
import { readCollectionPolicy, normalizeItemHash } from "./shared/v3-collection-policy.ts";

type TonCenterNft = {
  address?: string;
  index?: number | string;
  collection_address?: string;
  owner_address?: string;
  init?: boolean;
  on_sale?: boolean;
  content?: Record<string, unknown>;
  code_hash?: string;
  collection?: { address?: string; code_hash?: string; collection_content?: Record<string, unknown> };
};

type TonCenterNftResponse = {
  nft_items?: TonCenterNft[];
  address_book?: Record<string, AddressBookEntry>;
  metadata?: Record<string, AddressMetadata>;
};

function getString(
  value: unknown,
): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function getTokenInfo(
  metadata: Record<string, AddressMetadata>,
  address: string,
): TokenInfo | undefined {
  return getAddressMetadata(metadata, address)?.token_info?.[0];
}

function isOfficialFragmentGift(
  content: Record<string, unknown>,
  itemInfo: TokenInfo | undefined,
  itemMetadata: AddressMetadata | undefined,
  collectionMetadata: AddressMetadata | undefined,
): boolean {
  // Telegram collectible gifts exported through Fragment expose a canonical
  // Fragment gift metadata URI. Require both item and collection to be
  // independently indexed and marked valid/non-scam by TON Center.
  if (
    !isVerifiedMetadata(itemMetadata, "nft_items") ||
    !isVerifiedMetadata(collectionMetadata, "nft_collections")
  ) {
    return false;
  }

  const metadata = itemInfo as (TokenInfo & {
    uri?: unknown;
    external_url?: unknown;
  }) | undefined;
  const candidates = [
    getString(content.uri),
    getString(content.external_url),
    getString(metadata?.uri),
    getString(metadata?.external_url),
  ].filter((value): value is string => Boolean(value));

  return candidates.some((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" &&
        url.hostname === "nft.fragment.com" &&
        /^\/gift\/[A-Za-z0-9_-]+\.json$/.test(url.pathname);
    } catch {
      return false;
    }
  });
}
Deno.serve(async (request: Request) => {
  const corsResponse = handleCors(request);
  if (corsResponse) return corsResponse;

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    // NFT ownership is public on-chain data. A connected wallet address is
    // sufficient for this read-only lookup; listing and escrow operations
    // continue to require their own server-side wallet proof authorization.
    const body = await request.json().catch(() => null) as
      | { wallet_address?: unknown }
      | null;
    if (
      !body ||
      typeof body.wallet_address !== "string" ||
      body.wallet_address.length > 128
    ) {
      return jsonResponse({ error: "A valid wallet_address is required" }, 400);
    }

    let walletAddress: string;
    try {
      walletAddress = normalizeTonAddress(body.wallet_address);
    } catch {
      return jsonResponse({ error: "Invalid TON wallet address" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Server configuration unavailable");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const allowlistRequest = supabase
      .from("telegram_nft_collection_allowlist")
      .select("asset_type, collection_address, network, enabled")
      .eq("network", "-239")
      .eq("enabled", true);

    const collected: TonCenterNft[] = [];
    const collectedMetadata: Record<string, AddressMetadata> = {};
    const collectedAddressBook: Record<string, AddressBookEntry> = {};

    const pageSize = 1000;
    const maxPages = 10;
    const concurrentPages = 3;
    let truncated = false;

    const fetchNftPage = async (page: number) => {
      const params = new URLSearchParams({
        owner_address: walletAddress,
        limit: String(pageSize),
        offset: String(page * pageSize),
        include_on_sale: "false",
      });
      return await tonCenterGet<TonCenterNftResponse>(
        `/nft/items?${params.toString()}`,
      );
    };

    const mergePage = (result: TonCenterNftResponse) => {
      collected.push(...(result.nft_items ?? []));
      if (result.metadata) Object.assign(collectedMetadata, result.metadata);
      if (result.address_book) Object.assign(collectedAddressBook, result.address_book);
      return (result.nft_items ?? []).length;
    };

    // Fetch the first page to determine whether more pages exist, then fetch
    // subsequent pages in small parallel batches to reduce total round trips.
    const [{ data: allowlist, error: allowlistError }, firstPage, chainPolicy] = await Promise.all([allowlistRequest, fetchNftPage(0), readCollectionPolicy()]);
    if (allowlistError) {
      throw new Error("Unable to load official collection allowlist");
    }

    const allowedCollections = buildAllowedCollections(
      (allowlist ?? []) as AllowlistRow[],
    );

    let lastPageSize = mergePage(firstPage);
    let pagesFetched = 1;

    while (lastPageSize === pageSize && pagesFetched < maxPages) {
      const batchSize = Math.min(concurrentPages, maxPages - pagesFetched);
      const pageNumbers = Array.from(
        { length: batchSize },
        (_, index) => pagesFetched + index,
      );
      const results = await Promise.all(pageNumbers.map(fetchNftPage));

      const pageSizes = results.map((result) => mergePage(result));
      lastPageSize = pageSizes[pageSizes.length - 1] ?? 0;
      pagesFetched += batchSize;

      // A short page marks the end of the result set. Do not request further offsets.
      if (pageSizes.some((size) => size < pageSize)) {
        lastPageSize = 0;
        break;
      }
    }

    if (pagesFetched === maxPages && lastPageSize === pageSize) {
      truncated = true;
    }

    let partial = !chainPolicy;
    const parseItem = async (nft: TonCenterNft) => {
      if (
        !nft.address ||
        !nft.owner_address ||
        !nft.collection_address ||
        nft.init !== true ||
        nft.on_sale === true
      ) {
        return undefined;
      }

      let itemAddress: string;
      let collectionAddress: string;

      try {
        itemAddress = normalizeTonAddress(nft.address);
        collectionAddress = normalizeTonAddress(nft.collection_address);
      } catch {
        return undefined;
      }

      if (!isWalletOwner(nft.owner_address, walletAddress)) return undefined;

      let itemIndex = typeof nft.index === "number" && Number.isSafeInteger(nft.index) &&
          nft.index >= 0
        ? String(nft.index)
        : typeof nft.index === "string" && /^\d+$/.test(nft.index)
        ? nft.index
        : null;

      const itemMetadata = getAddressMetadata(collectedMetadata, itemAddress);
      const collectionMetadata = getAddressMetadata(
        collectedMetadata,
        collectionAddress,
      );

      if (
        !isVerifiedMetadata(itemMetadata, "nft_items") ||
        !isVerifiedMetadata(collectionMetadata, "nft_collections")
      ) {
        return undefined;
      }

      const itemInfo = getTokenInfo(collectedMetadata, itemAddress);
      const content = nft.content ?? {};
      // All production escrow collections must be enabled in the server-side
      // allowlist. Fragment metadata alone never authorizes NFT custody.
      const authorizedType = allowedCollections.get(collectionAddress);
      // Discovery is read-only. Matching code and canonical metadata are
      // signals, not proof of official collection identity or custody approval.
      const giftUri = getString(content.uri);
      const collectionUri = getString(nft.collection?.collection_content?.uri);
      const slug = giftUri?.match(/^https:\/\/nft\.fragment\.com\/gift\/([a-z0-9]+)-[0-9]+\.json$/)?.[1];
      const discoveredGift = !authorizedType && Boolean(slug) &&
        collectionUri === `https://nft.fragment.com/collection/${slug}.json` &&
        nft.code_hash === "MNzX1bb89ZaMJ5Hh4xrXMvJnLymG4daXDrA8yiLSMlE=" &&
        nft.collection?.code_hash === "iEEMIg+CIYFmgmnOg+ucwNOznCGZnItV3gM2CiDnwoI=" &&
        nft.collection?.address?.toLowerCase() === collectionAddress.toLowerCase() &&
        isOfficialFragmentGift(content, itemInfo, itemMetadata, collectionMetadata);
      const assetType = authorizedType ?? (discoveredGift ? "gift" : undefined);
      if (!assetType) return undefined;

      if (["username", "phone_number", "gift"].includes(assetType)) {
        // All official Telegram NFT kinds derive StateInit from the full uint256 index.
        // Indexer numbers may be truncated or negative; always use the contract getter.
        try {
          const response = await fetch(
            `https://tonapi.io/v2/blockchain/accounts/${encodeURIComponent(itemAddress)}/methods/get_nft_data`,
            { signal: AbortSignal.timeout(12000) },
          );
          if (!response.ok) { partial = true; return undefined; }
          const getter = await response.json();
          const decoded = getter?.decoded;
          if (getter?.success !== true || getter?.exit_code !== 0 || decoded?.init !== true ||
              typeof decoded.index !== "string" || !/^\d{1,78}$/.test(decoded.index) ||
              normalizeTonAddress(decoded.collection_address) !== collectionAddress ||
              !isWalletOwner(decoded.owner_address, walletAddress)) return undefined;
          itemIndex = decoded.index;
        } catch {
          // Keep incomplete reads distinguishable from a complete wallet snapshot.
          partial = true;
          return undefined;
        }
      }
      if (itemIndex === null) return undefined;
      if (assetType === "gift" &&
          !isOfficialFragmentGift(content, itemInfo, itemMetadata, collectionMetadata)) {
        return undefined;
      }

      if (
        assetType === "phone_number" &&
        !hasTeleitemInterface(collectedAddressBook, itemAddress)
      ) {
        return undefined;
      }

      const itemHash = normalizeItemHash(nft.code_hash);
      const collectionReady = Boolean(authorizedType === assetType && itemHash && chainPolicy?.(collectionAddress,assetType,itemHash));
      const name = itemInfo?.name ||
        getString(content.name) ||
        itemAddress;

      const description = itemInfo?.description ||
        getString(content.description) ||
        "";

      const imageUrl = itemInfo?.image ||
        getString(content.image) ||
        getString(content.image_url) ||
        null;

      return {
        address: itemAddress,
        collection_address: collectionAddress,
        item_index: itemIndex,
        type: assetType,
        collection_authorized: collectionReady,
        verification_status: collectionReady ? "allowlisted" : authorizedType ? "collection_pending" : "discovered_unverified",
        name,
        description,
        image_url: imageUrl,
      };
    };
    // Limit outstanding getter requests to avoid a burst against the public RPC.
    // Preserve the source ordering while independent NFT reads overlap.
    const results: Awaited<ReturnType<typeof parseItem>>[] = new Array(collected.length);
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(4, collected.length) }, async () => {
      while (cursor < collected.length) {
        const i = cursor++;
        results[i] = await parseItem(collected[i]);
      }
    }));
    const items = results.filter((item): item is NonNullable<typeof item> => item !== undefined);

    return jsonResponse({
      success: true,
      items,
      truncated,
      partial,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("nft-wallet-assets failed:", message);

    return jsonResponse({
      error: "Unable to retrieve Telegram NFT assets",
    }, 500);
  }
});
