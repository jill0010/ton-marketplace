import { useEffect, useRef, useState } from "react";
import { useTonConnectUI } from "@tonconnect/ui-react";
import { Address } from "@ton/core";
import {
  buildPublishProductV2Payload,
  buildSingleApprovalV4TransferPayload,
  MARKETPLACE_V4_NFT_TRANSFER_MESSAGE_VALUE,
  createMarketplaceV2PaymentQueryId,
  buildNftEscrowTransferPayload,
  MARKETPLACE_V2_NFT_TRANSFER_MESSAGE_VALUE,
  MARKETPLACE_V2_LISTING_MESSAGE_VALUE,
  MarketplaceV2AssetKind,
} from "../lib/marketplaceV2.ts";
import { anonymousSupabase } from "../lib/supabase.ts";
import {useAuctionPageScope} from "./useAuctionPageScope";
import {observedInventoryAsset,readObservedInventory,withInventoryPage} from "../lib/observed-nft-inventory";
import {createFixedListingScope,fixedListingAssetMatches,runFixedListingRequest,verifyFixedListingSession,type FixedListingScope} from "../lib/fixed-listing-scope";
import { useLanguage } from "../lib/useLanguage.ts"
import { useVerifiedTonWallet } from "./useVerifiedTonWallet.ts";
import {parseUnifiedSaleTerms,type UnifiedSaleTerms} from "../../supabase/functions/_shared/marketplace-v4-sale-terms.ts";
import { getV4MainnetBinding } from "../../supabase/functions/_shared/marketplace-v4-release.ts";

const PRODUCTION_V3_MARKETPLACE = Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg");
const PRODUCTION_V3_ESCROW = Address.parse("EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC");

export type ListingNftAsset = {
  address: string;
  collection_address: string;
  item_index: string;
  type: "username" | "phone_number" | "gift";
  name: string;
  description: string;
  image_url: string | null;
  collection_authorized?: boolean;
  verification_status?: string;
};

type PendingListing = {
  chainVersion?: "v4-mainnet";
  saleTerms?: UnifiedSaleTerms;
  asset: ListingNftAsset;
  productId: string;
  queryId: string;
  escrowId: string;
  price: string;
  description: string;
  marketplaceAddress: string;
  escrowAddress: string;
  sellerWallet: string;
  step: "registration" | "transfer" | "sync";
  publishAttemptedAt?: number;
  publishValidUntil?: number;
  transferAttemptedAt?: number;
  transferAcknowledgedAt?: number;
};

export type CompletedListing = { productId: string; assetAddress: string; sellerWallet: string; price: string };

export function useNftListing(onComplete: (listing: CompletedListing) => void | Promise<void>) {
  const { t } = useLanguage();
  const [tonConnectUI] = useTonConnectUI();
  const { walletAddress, isWalletVerified, walletVerification } = useVerifiedTonWallet();
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [listingMessage, setListingMessage] = useState("");
  const [pendingListing, setPendingListing] = useState<PendingListing | null>(null);
  const [registrationStatus, setRegistrationStatus] = useState("");
  const [walletConfirmation, setWalletConfirmation] = useState(false);
  const busyRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const [retryCustodyAvailable, setRetryCustodyAvailable] = useState(false);
  const publishRequestRef = useRef(0);
  const normalize=(address:string)=>Address.parse(address).toRawString();
  let scopedWallet:string|null=null;
  try{if(isWalletVerified&&walletVerification?.address)scopedWallet=normalize(walletVerification.address)}catch{/* invalid wallet remains closed */}
  const listingPage=useAuctionPageScope(scopedWallet,"fixed-price-listing");
  const listingScopeReady=!!listingPage&&listingPage.live();
  const operationRef=useRef<{id:number;scope:FixedListingScope}|null>(null);
  const readNative=async()=>{const r=await anonymousSupabase.auth.getSession();if(r.error)throw Error("Listing session unavailable");return r.data.session};
  const invokeWithBearer=(endpoint:string,body:Record<string,unknown>,token:string)=>anonymousSupabase.functions.invoke(endpoint,{body,headers:{Authorization:"Bearer "+token}});
  const hasObservedListingAsset=(asset:ListingNftAsset)=>observedInventoryAsset(listingPage,asset,normalize);
  async function readListingAssets(wallet:string,live:()=>boolean){
    if(!listingPage)throw Error("Verified listing page unavailable");
    return readObservedInventory(listingPage,wallet,normalize,readNative,live,Date.now,token=>invokeWithBearer("nft-wallet-assets",{wallet_address:wallet},token));
  }
  async function checkListingProof(wallet:string,asset:ListingNftAsset,live:()=>boolean){
    if(!listingPage||!hasObservedListingAsset(asset))throw Error("Refresh verified NFT assets first");
    return withInventoryPage(listingPage,wallet,normalize,readNative,()=>live()&&hasObservedListingAsset(asset),Date.now,token=>invokeWithBearer("ton-proof-status",{},token));
  }
  function operation(requestId:number){
    const op=operationRef.current;
    if(!op||op.id!==requestId||requestId!==publishRequestRef.current||!op.scope.live())throw Error("Listing page authority changed");
    return op.scope;
  }
  function beginOperation(requestId:number,asset:ListingNftAsset,price:string,terms?:UnifiedSaleTerms){
    if(!listingPage||!listingPage.live())throw Error("Reopen the verified wallet page before listing");
    operationRef.current={id:requestId,scope:createFixedListingScope(listingPage,asset,price,terms,normalize)};
  }
  function finishOperation(requestId:number){
    if(operationRef.current?.id===requestId){operationRef.current.scope.finish();operationRef.current=null}
  }
  function liveOperation(requestId:number,scope:FixedListingScope){
    return requestId===publishRequestRef.current&&operationRef.current?.scope===scope&&!stopRequestedRef.current&&scope.live();
  }
  async function invokeListing(requestId:number,endpoint:string,options:{body:Record<string,unknown>},receipt?:PendingListing){
    const scope=operation(requestId);
    return runFixedListingRequest(scope,endpoint,options.body,receipt,normalize,readNative,()=>liveOperation(requestId,scope),Date.now,(body,token)=>invokeWithBearer(endpoint,body,token));
  }
  async function verifyListingBeforeWallet(requestId:number){
    const scope=operation(requestId);
    await verifyFixedListingSession(scope,readNative,()=>liveOperation(requestId,scope),Date.now,async()=>undefined);
    operation(requestId);
  }

  useEffect(() => {
    publishRequestRef.current += 1;
    operationRef.current?.scope.finish();operationRef.current=null;
    busyRef.current = false;
    stopRequestedRef.current = false;
    setRetryCustodyAvailable(false);
    setPublishing(false);
    setWalletConfirmation(false);

    return () => {
      publishRequestRef.current += 1;
      operationRef.current?.scope.finish();operationRef.current=null;
    };
  }, [walletAddress, isWalletVerified]);

  function pendingKey(seller: string, asset: string) {
    return "ton-marketplace-pending-listing-v3:" + Address.parse(seller).toRawString() + ":" + Address.parse(asset).toRawString();
  }

  // Only unresolved requests are persisted, isolated by seller and NFT.
  // Read the previous singleton only when it belongs to this exact NFT.
  function getPendingListing(seller: string, asset: string): PendingListing | null {
    const key = pendingKey(seller, asset);
    const scoped = localStorage.getItem(key);
    const legacy = localStorage.getItem("ton-marketplace-pending-listing-v2");
    function parse(raw: string): PendingListing {
      const value = JSON.parse(raw) as PendingListing;
      if (!value?.asset || typeof value.productId !== "string" ||
          typeof value.queryId !== "string" || typeof value.price !== "string" ||
          typeof value.sellerWallet !== "string" || typeof value.marketplaceAddress !== "string" ||
          typeof value.escrowAddress !== "string" ||
          !["registration", "transfer", "sync"].includes(value.step)) {
        throw new Error("Invalid unresolved listing. No new payment was sent.");
      }
      return value;
    }
    if (scoped) {
      const value = parse(scoped);
      if (pendingKey(value.sellerWallet, value.asset.address) !== key) throw new Error("Unresolved listing identity mismatch.");
      return value;
    }
    if (legacy) {
      const value = parse(legacy);
      if (pendingKey(value.sellerWallet, value.asset.address) === key) return value;
    }
    return null;
  }

  function persistPendingListing(value: PendingListing | null, completed?: PendingListing) {
    const identity = value ?? completed;
    if (!identity) throw new Error("Missing listing identity.");
    const key = pendingKey(identity.sellerWallet, identity.asset.address);
    const legacy = localStorage.getItem("ton-marketplace-pending-listing-v2");
    let matchingLegacy = false;
    if (legacy) {
      const previous = JSON.parse(legacy) as PendingListing;
      matchingLegacy = pendingKey(previous.sellerWallet, previous.asset.address) === key;
    }
    if (value) {
      localStorage.setItem(key, JSON.stringify(value));
    } else {
      localStorage.removeItem(key);
    }
    // Migrate only this NFT; never delete another unresolved payment record.
    if (matchingLegacy) localStorage.removeItem("ton-marketplace-pending-listing-v2");
    setPendingListing(value);
  }

  function getRecoverableAssets(seller: string): ListingNftAsset[] {
    const assets: ListingNftAsset[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || (!key.startsWith("ton-marketplace-pending-listing-v3:") && key !== "ton-marketplace-pending-listing-v2")) continue;
      try {
        const pending = JSON.parse(localStorage.getItem(key) ?? "null") as PendingListing | null;
        if (pending?.asset && (pending.transferAttemptedAt || pending.step === "sync") &&
            Address.parse(pending.sellerWallet).equals(Address.parse(seller))) assets.push(pending.asset);
      } catch { /* malformed record is not a recoverable asset */ }
    }
    return assets;
  }

  // Reconcile the old registration inside the normal Sell action, under
  // the same busy lock. Local drafts never determine an on-chain price.
  // Never discard an NFT custody request or existing chain reservation.
  async function recoverUnregisteredListing(pending: PendingListing, requestId: number): Promise<"cleared" | "locked" | "wait"> {
    if(pending.step!=="registration" || pending.escrowId!=="0" ||
       pending.transferAttemptedAt!==undefined || pending.transferAcknowledgedAt!==undefined ||
       !Address.parse(pending.marketplaceAddress).equals(PRODUCTION_V3_MARKETPLACE) ||
       !Address.parse(pending.escrowAddress).equals(PRODUCTION_V3_ESCROW))return "locked";
    currentListing(pending,requestId);
    const {data,error}=await invokeListing(requestId,"marketplace-v2-state",{body:{
      action:"recover-unregistered-listing",product_id:pending.productId,query_id:pending.queryId,
      wallet_address:pending.sellerWallet,item_address:pending.asset.address,
      collection_address:pending.asset.collection_address,item_index:pending.asset.item_index,kind:pending.asset.type
    }},pending);
    currentListing(pending,requestId);
    if(error||data?.success!==true||data.mayBroadcast!==false)throw Error(t("Unable to check the old listing. No new transaction was requested.","暂时无法查询旧上架请求，未发起新交易。"));
    if(data.no_reservation!==true)return "locked";
    // Superseded IDs cannot be accepted by the current contract. Otherwise
    // retain the old request until its wallet validity and observation margin
    // have elapsed. Absence is not evidence that a prior fee was refunded.
    if(data.identifiers_superseded!==true){
      if(data.same_identifiers!==true)return "locked";
      const attemptedAt=pending.publishAttemptedAt;
      if(typeof attemptedAt!=="number"||!Number.isFinite(attemptedAt))return "wait";
      const expiresAt=typeof pending.publishValidUntil==="number"&&Number.isSafeInteger(pending.publishValidUntil)
        ? Math.max(attemptedAt+300000,pending.publishValidUntil*1000)
        : attemptedAt+300000;
      if(Date.now()<expiresAt+300000)return "wait";
    }
    currentListing(pending,requestId);
    persistPendingListing(null,pending);
    return "cleared";
  }

  async function handlePublish(selectedAsset: ListingNftAsset, price: string, description = "",saleTerms?:UnifiedSaleTerms) {
    if (!isWalletVerified || !walletVerification || busyRef.current) return;
    if (!/^\d+(\.\d{1,9})?$/.test(price.trim()) || Number(price) <= 0 || Number(price) > 1000000000) { setPublishError(t("Invalid sale price.", "出售价格无效。")); return; }

    const sellerWallet = walletVerification.address;
    const wallet = tonConnectUI.wallet;
    if (!wallet || wallet.account.address !== sellerWallet || wallet.account.chain !== "-239") {
      setPublishError("当前连接的钱包与已验证的 TON 主网钱包不一致。");
      return;
    }

    const requestId = ++publishRequestRef.current;
    busyRef.current = true;
    stopRequestedRef.current = false;
    setPublishing(true);
    resetListingFeedback();
    setListingMessage(t("Preparing your listing…", "正在准备上架……"));

    try {
      if(!hasObservedListingAsset(selectedAsset))throw Error(t("Refresh verified NFT assets before starting a listing.","请刷新已验证的 NFT 资产后重新上架。"));
      selectedAsset=structuredClone(selectedAsset);
      saleTerms=saleTerms?structuredClone(saleTerms):undefined;
      const previous=getPendingListing(sellerWallet, selectedAsset.address);
      beginOperation(requestId,selectedAsset,price.trim(),previous?.chainVersion==="v4-mainnet"?parseUnifiedSaleTerms(previous.saleTerms):saleTerms??{expiresAt:0,anchorMicros:"0"});
      if(previous&&!fixedListingAssetMatches(operation(requestId),previous.sellerWallet,previous.asset,normalize))throw Error("Original listing asset changed");
      if(previous){
        if(previous.chainVersion==="v4-mainnet"){
          if(previous.price!==price.trim())throw Error(t("The original NFT transfer is unresolved. Keep its original price and check its status.","原 NFT 转移尚未确认，请保留原售价并查询状态。"));
          setPendingListing(previous);
          await advanceV4Listing(previous,requestId);
          return;
        }
        const result=await recoverUnregisteredListing(previous,requestId);
        if(result==="wait")throw Error(t("The previous wallet request may still be valid. Cancel it in your wallet and retry after its expiry and confirmation window. Your new price has not been submitted.", "原钱包请求可能仍有效，请在钱包取消原请求，待有效期及确认窗口结束后重试。新售价尚未提交。"));
        if(result==="locked"){
          // A confirmed chain registration must continue at its original
          // exact price; never silently submit or substitute a different price.
          if(previous.price!==price.trim())throw Error(t("The original listing cannot be safely replaced. Its original price is "+previous.price+" GRAM. No new wallet transaction was requested.", "原上架记录暂不可安全替换，原售价为 "+previous.price+" GRAM。未发起新钱包交易。"));
          setPendingListing(previous);
          await advanceListing(previous,requestId);
          return;
        }
      }
      if (selectedAsset.collection_authorized !== true) {
        throw new Error(t("This collection has not been approved for on-chain custody. Wallet discovery is not listing authorization.", "该集合尚未获得链上托管授权；钱包资产展示不代表允许上架。"));
      }
      if(getV4MainnetBinding()){
        await startV4Listing(selectedAsset,price.trim(),description.trim(),sellerWallet,requestId,saleTerms??{expiresAt:0,anchorMicros:"0"});
        return;
      }
      if(saleTerms)throw Error("Unified V4 sale terms require a reviewed V4 binding");
      const { data: state, error: stateError } = await invokeListing(requestId,
        "marketplace-v2-state",
        { body: { action: "next-listing-ids", item_address: selectedAsset.address, wallet_address: sellerWallet, collection_address: selectedAsset.collection_address, item_index: selectedAsset.item_index, kind: selectedAsset.type } },
      );
      if (stateError) throw new Error(state?.error || stateError.message || "Unable to read Marketplace V2 state");
      if (state?.success !== true || typeof state.marketplace_address !== "string" ||
          typeof state.escrow_address !== "string" || typeof state.next_product_id !== "string" ||
          typeof state.next_query_id !== "string") {
        throw new Error(typeof state?.error === "string" ? state.error : "Marketplace V2 mainnet contracts are not configured.");
      }
      if (!Address.parse(state.marketplace_address).equals(PRODUCTION_V3_MARKETPLACE) ||
          !Address.parse(state.escrow_address).equals(PRODUCTION_V3_ESCROW)) {
        throw new Error("上架接口返回的合约不是已部署的生产 V3 Marketplace 和 Escrow。未发送钱包交易。");
      }
      if (state.collection_ready !== true) {
        throw new Error(t("This collection is not yet configured in the mainnet escrow. No wallet transaction was requested.", "此集合尚未完成主网托管配置，未发送钱包交易。"));
      }
      if (state.item_ready !== true) {
        throw new Error(t("Unable to confirm the current NFT owner and index. No wallet transaction was requested. Refresh assets and try again.", "暂时无法核验 NFT 当前所有者及索引，未发送钱包交易。请刷新资产后重试。"));
      }
      if (state.listing_enabled !== true) {
        throw new Error(t("Marketplace V2 NFT listing is paused until deployment and testnet rehearsal are approved.", "Marketplace V2 尚未完成部署及测试网验收，NFT 上架仍处于关闭状态。"));
      }
      if (state.escrow_configured !== true || state.treasury_configured !== true) {
        throw new Error(t("Marketplace V2 Escrow and platform treasury must both be configured before listing.", "上架前必须完成 Marketplace V2 Escrow 和平台金库配置。"));
      }

      // Preserve the distinct contract asset kind for all three official collectible types.
      const kind = selectedAsset.type === "username" ? MarketplaceV2AssetKind.Username
        : selectedAsset.type === "phone_number" ? MarketplaceV2AssetKind.PhoneNumber
        : MarketplaceV2AssetKind.Gift;
      const productId = BigInt(state.next_product_id);
      const queryId = BigInt(state.next_query_id);
      const validUntil = Math.floor(Date.now() / 1000) + 300;
      const pending: PendingListing = {
        asset: selectedAsset,
        productId: productId.toString(),
        queryId: queryId.toString(),
        escrowId: "0",
        price: price.trim(),
        description: description.trim(),
        marketplaceAddress: state.marketplace_address,
        escrowAddress: state.escrow_address,
        sellerWallet,
        step: "registration",
        publishAttemptedAt: Date.now(),
        publishValidUntil: validUntil,
        transferAttemptedAt: undefined,
      };

      if (requestId !== publishRequestRef.current || tonConnectUI.wallet?.account.address !== sellerWallet || tonConnectUI.wallet?.account.chain !== "-239" || getPendingListing(sellerWallet, selectedAsset.address)) throw new Error(t("Wallet or pending listing changed. No new payment was sent.", "钱包或待上架记录已变化，未发送新付款。"));
      // Build and validate the payload before persisting an unresolved
      // request. A local construction failure must not lock a draft price.
      const payload = buildPublishProductV2Payload({
        expectedProductId: productId,
        queryId,
        nftItem: selectedAsset.address,
        collection: selectedAsset.collection_address,
        itemIndex: BigInt(selectedAsset.item_index),
        kind,
        priceTon: pending.price,
      });
      // Persist immediately before opening the wallet, never before payload validation.
      persistPendingListing(pending);
      setListingMessage(t("Confirm the listing fee in your wallet. The NFT transfer will require a separate wallet confirmation.", "请在钱包确认上架费用。之后钱包会另行请求确认 NFT 托管。"));
      try {
        await verifyListingBeforeWallet(requestId);
        currentListing(pending, requestId);
        setWalletConfirmation(true);
        await withWalletTimeout(tonConnectUI.sendTransaction({
          validUntil,
          network: "-239",
          from: sellerWallet,
          messages: [{
            address: pending.marketplaceAddress,
            amount: MARKETPLACE_V2_LISTING_MESSAGE_VALUE.toString(),
            payload,
          }],
        }, { modals: [], notifications: [] }));
      } catch (cause) {
        if (cause instanceof Error && cause.name === "UserRejectsError" && requestId === publishRequestRef.current) {
          currentListing(pending, requestId, true);
          persistPendingListing(null, pending);
          setListingMessage("");
          setPublishError(t("Transaction cancelled. You can sell again.", "交易已取消，可以重新出售。"));
          return;
        }
        // TON Connect can fail to acknowledge a transaction that reached
        // Mainnet. Never replay a 0.2 TON registration on this error.
        if (requestId === publishRequestRef.current) {
          setPublishError(t("Wallet confirmation is uncertain. Select Continue listing to check the existing request without paying again.", "钱包确认结果暂不明确。请点击继续上架，系统将核对原请求，不会重复支付。"));
        }
        return;
      } finally { if (requestId === publishRequestRef.current) setWalletConfirmation(false); }
      if (requestId !== publishRequestRef.current) return;
      await advanceListing(pending, requestId);
    } catch (error) {
      if (requestId === publishRequestRef.current) {
        setPublishError(error instanceof Error ? error.message : "NFT listing failed.");
      }
    } finally {
      finishOperation(requestId);
      // Success and uncertain wallet acknowledgements must both release the
      // busy flag. The persisted registration still prevents a second payment.
      if (requestId === publishRequestRef.current) { busyRef.current = false; setPublishing(false); setWalletConfirmation(false); }
    }
  }

  // A missing wallet acknowledgement is not evidence that nothing was sent.
  // Keep the original request and never replay either wallet transaction.
  async function withWalletTimeout<T>(promise: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([promise, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Wallet acknowledgement timed out")), 90000);
      })]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  function currentListing(pending: PendingListing, requestId: number, recordWalletResult = false) {
    const scope=operation(requestId);
    if(!fixedListingAssetMatches(scope,pending.sellerWallet,pending.asset,normalize))throw Error("Listing asset scope changed");
    const v4=pending.chainVersion==="v4-mainnet"?getV4MainnetBinding():null;
    const bound=pending.chainVersion==="v4-mainnet"
      ? !!v4&&Address.parse(pending.marketplaceAddress).equals(Address.parse(v4.marketplace))&&Address.parse(pending.escrowAddress).equals(Address.parse(v4.escrow))
      : Address.parse(pending.marketplaceAddress).equals(PRODUCTION_V3_MARKETPLACE)&&Address.parse(pending.escrowAddress).equals(PRODUCTION_V3_ESCROW);
    if ((!recordWalletResult && stopRequestedRef.current) || requestId !== publishRequestRef.current ||
        tonConnectUI.wallet?.account.address !== pending.sellerWallet ||
        tonConnectUI.wallet?.account.chain !== "-239" ||
        !bound) {
      throw new Error(t("Wallet changed. Reconnect the original seller wallet to continue.", "钱包已变化，请连接原卖家钱包继续上架。"));
    }
    const saved = getPendingListing(pending.sellerWallet, pending.asset.address);
    if (!saved || JSON.stringify(saved) !== JSON.stringify(pending)) {
      throw new Error(t("The original listing changed. Reload to continue safely.", "原上架记录已变化，请刷新页面后继续。"));
    }
  }

  // One customer-funded message. All allocated contract IDs are discovered
  // afterward by NFT address. An uncertain acknowledgement is never replayed.
  async function startV4Listing(asset:ListingNftAsset,price:string,description:string,sellerWallet:string,requestId:number,saleTerms:UnifiedSaleTerms){
    const terms=parseUnifiedSaleTerms(saleTerms);
    const binding=getV4MainnetBinding();
    if(!binding)throw Error("V4 production binding unavailable");
    const body={wallet_address:sellerWallet,item_address:asset.address,collection_address:asset.collection_address,item_index:asset.item_index,kind:asset.type,price,network_global_id:-239,sale_terms:terms};
    const {data,error}=await invokeListing(requestId,"marketplace-v2-state",{body:{...body,action:"v4-listing-prepare"}});
    if(error){
      const context=(error as {context?:Response}).context;
      const detail=await context?.json().catch(()=>null);
      if(detail?.code==="LISTING_BELOW_MINIMUM")throw Error(t("Minimum listing price is 6.15 USD equivalent.","最低上架售价为 6.15 USD 等值。"));
      if(detail?.code==="LISTING_DURATION_TOO_LONG")throw Error(t("Fixed prices above 8,001 USD equivalent may last at most 30 days.","高于 8,001 USD 等值的固定价商品出售期限最长 30 天。"));
    }
    if(error||data?.success!==true||data.chain_version!=="v4-mainnet"||data.listing_enabled!==true||data.unified_protocol!==1||data.sale_terms?.expiresAt!==terms.expiresAt||data.sale_terms?.anchorMicros!==terms.anchorMicros||
       !Address.parse(data.marketplace_address).equals(Address.parse(binding.marketplace))||
       !Address.parse(data.escrow_address).equals(Address.parse(binding.escrow)))throw Error(t("V4 listing is not yet available.","V4 上架暂未开放。"));
    const kind=asset.type==="username"?MarketplaceV2AssetKind.Username:asset.type==="phone_number"?MarketplaceV2AssetKind.PhoneNumber:MarketplaceV2AssetKind.Gift;
    const validUntil=Math.floor(Date.now()/1000)+300;
    const payload=buildSingleApprovalV4TransferPayload({queryId:createMarketplaceV2PaymentQueryId(),escrowAddress:binding.escrow,sellerAddress:sellerWallet,collection:asset.collection_address,itemIndex:BigInt(asset.item_index),kind,priceTon:price,unifiedTerms:{expiresAt:terms.expiresAt,anchorMicros:BigInt(terms.anchorMicros)}});
    const pending:PendingListing={chainVersion:"v4-mainnet",saleTerms:terms,asset,price,description,productId:"0",queryId:"0",escrowId:"0",marketplaceAddress:binding.marketplace,escrowAddress:binding.escrow,sellerWallet,step:"transfer",transferAttemptedAt:Date.now(),publishValidUntil:validUntil};
    if(requestId!==publishRequestRef.current||stopRequestedRef.current||tonConnectUI.wallet?.account.address!==sellerWallet||tonConnectUI.wallet?.account.chain!=="-239"||getPendingListing(sellerWallet,asset.address))throw Error("Listing identity changed; no transaction requested");
    await verifyListingBeforeWallet(requestId);
    if(getPendingListing(sellerWallet,asset.address)||tonConnectUI.wallet?.account.address!==sellerWallet||tonConnectUI.wallet?.account.chain!=="-239")throw Error("Listing changed before wallet request");
    persistPendingListing(pending);
    currentListing(pending,requestId);
    setWalletConfirmation(true);
    setListingMessage(t("Confirm the NFT listing once in your wallet.","请在钱包确认一次 NFT 上架。"));
    void withWalletTimeout(tonConnectUI.sendTransaction({validUntil,network:"-239",from:sellerWallet,messages:[{address:Address.parse(asset.address).toString({bounceable:true,testOnly:false}),amount:MARKETPLACE_V4_NFT_TRANSFER_MESSAGE_VALUE.toString(),payload}]},{modals:[],notifications:[]})).catch(()=>{
      // Even a rejected or timed-out bridge may be ambiguous. Observe only.
      if(requestId===publishRequestRef.current)setWalletConfirmation(false);
    });
    await advanceV4Listing(pending,requestId);
  }
  async function advanceV4Listing(initial:PendingListing,requestId:number){
    let pending=initial;
    setRegistrationStatus(t("Waiting for listing confirmation…","正在等待上架确认……"));
    const body={wallet_address:pending.sellerWallet,item_address:pending.asset.address,collection_address:pending.asset.collection_address,item_index:pending.asset.item_index,kind:pending.asset.type,price:pending.price,network_global_id:-239,sale_terms:parseUnifiedSaleTerms(pending.saleTerms)};
    for(let attempt=0;attempt<30;attempt++){
      currentListing(pending,requestId);
      const {data,error}=await invokeListing(requestId,"marketplace-v2-state",{body:{...body,action:"v4-listing-status"}});
      currentListing(pending,requestId);
      if(!error&&data?.success===true&&data.chain_version==="v4-mainnet"&&data.network_global_id===-239&&data.receipt_status==="active"&&data.unified_protocol===1&&data.sale_terms?.expiresAt===body.sale_terms.expiresAt&&data.sale_terms?.anchorMicros===body.sale_terms.anchorMicros&&
        Address.parse(data.marketplace_address).equals(Address.parse(pending.marketplaceAddress))&&Address.parse(data.escrow_address).equals(Address.parse(pending.escrowAddress))&&
        [data.product_id,data.query_id,data.escrow_id].every(v=>typeof v==="string"&&/^[1-9][0-9]{0,19}$/.test(v))){
        if(pending.productId!=="0"&&(pending.productId!==data.product_id||pending.queryId!==data.query_id||pending.escrowId!==data.escrow_id))throw Error("V4 listing receipt changed; original request preserved");
        setWalletConfirmation(false);
        pending={...pending,productId:data.product_id,queryId:data.query_id,escrowId:data.escrow_id,step:"sync"};
        persistPendingListing(pending);
        const result=await invokeListing(requestId,"publish-nft-product",{body:{...body,action:"v4-sync-listing",chain_version:"v4-mainnet",product_id:pending.productId,query_id:pending.queryId,escrow_id:pending.escrowId,name:pending.asset.name,description:pending.description}},pending);
        currentListing(pending,requestId);
        const id=result.data?.product?.id;
        if(result.error||result.data?.success!==true||typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw Error(t("NFT custody confirmed; product synchronization is pending. Check status without another transfer.","NFT 托管已确认，商品同步待完成。请查询状态，不要再次转移。"));
        persistPendingListing(null,pending);
        setRegistrationStatus("");
        setListingMessage(t("NFT listed successfully!","NFT 已成功上架！"));
        void onComplete({productId:id,assetAddress:pending.asset.address,sellerWallet:pending.sellerWallet,price:pending.price});
        return;
      }
      await new Promise<void>(resolve=>setTimeout(resolve,3000));
    }
    currentListing(pending,requestId);
    setWalletConfirmation(false);
    setRegistrationStatus(t("Listing is pending. Check status without another transfer.","上架待确认，请查询状态，不要再次转移 NFT。"));
  }

  // Invoked only from a seller's explicit listing/continue action, not on
  // mount. Read-only checks run internally; wallet authorization is separate.
  async function advanceListing(initial: PendingListing, requestId: number, retryCustody = false, observeOnly = false) {
    let pending = initial;
    const custodyReply: { state: "none" | "waiting" | "acknowledged" | "rejected" | "uncertain" } = { state: "none" };
    setListingMessage("");
    setRegistrationStatus(pending.step==="sync"?t("Checking the existing listing and product synchronization. No new transaction is requested.","正在核验原上架及商品同步状态，不会发起新交易。"):t("Checking listing confirmation…","正在核验上架确认……"));
    for (let attempt = 0; attempt < 20; attempt++) {
      currentListing(pending, requestId);
      currentListing(pending, requestId);
      const body = {
        query_id: pending.queryId, product_id: pending.productId,
        wallet_address: pending.sellerWallet, item_address: pending.asset.address,
        collection_address: pending.asset.collection_address,
        item_index: pending.asset.item_index, kind: pending.asset.type, price: pending.price,
      };
      const { data, error } = await invokeListing(requestId,"marketplace-v2-state", {
        body: { ...body, action: "escrow-registration" },
      },pending);
      currentListing(pending, requestId);
      if (error || data?.success !== true) {
        if (pending.transferAttemptedAt || pending.step === "sync") {
          setRegistrationStatus(t("Waiting for chain confirmation. No transaction will be repeated.", "正在等待链上确认，不会重复发起交易。"));
          await new Promise<void>(resolve => setTimeout(resolve, 3000));
          continue;
        }
        throw new Error(t("Unable to check listing status. Continue the existing listing; no payment is repeated.", "暂时无法查询上架状态，请继续原上架流程，不会重复支付。"));
      }
      if (data.record_matches === false || (data.registered === true && data.price_verified !== true)) {
        throw new Error(t("The on-chain listing identity or price does not match. No NFT was transferred.", "链上商品身份或售价不一致，已停止操作，不会转移 NFT。"));
      }
      if (data.registered === true && typeof data.escrow_id === "string" &&
          /^[1-9]\d*$/.test(data.escrow_id)) {
        if (data.record_matches !== true || data.price_verified !== true || data.listing_enabled !== true ||
            (pending.escrowId !== "0" && pending.escrowId !== data.escrow_id)) {
          throw new Error(t("Listing safety checks failed. The original request is preserved.", "上架安全核验未通过，原记录已保留。"));
        }
        if (data.record_status === 1) {
          setWalletConfirmation(false);
          pending = { ...pending, escrowId: data.escrow_id, step: "sync" };
          persistPendingListing(pending);
          setRegistrationStatus(t("Publishing your NFT…", "正在发布商品……"));
          currentListing(pending, requestId);
          const result = await invokeListing(requestId,"publish-nft-product", {
            body: { ...body, escrow_id: pending.escrowId, name: pending.asset.name, description: pending.description },
          },pending);
          currentListing(pending, requestId);
          if (result.error || result.data?.success !== true) {
            let detail = result.data;
            if (result.error && "context" in result.error && result.error.context instanceof Response) {
              try { detail = await result.error.context.clone().json(); } catch { /* retain generic error */ }
            }
            if(result.error?.name==="FunctionsFetchError"||result.error?.name==="FunctionsRelayError")throw new Error(t("Custody confirmed; the product synchronization service is temporarily unreachable. Your original listing is preserved. Check status again; do not pay or transfer the NFT again.","NFT 托管已确认，商品同步服务暂时无法连接。原上架记录已保留，请查询同步状态，不要再次付款或转移 NFT。"));
            throw new Error([detail?.code, detail?.error].filter(Boolean).join(": ") || result.error?.message || t("Unable to publish NFT.", "商品同步失败。"));
          }
          currentListing(pending, requestId);
          const productId = result.data.product?.id;
          if (typeof productId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId)) {
            throw Error(t("Listing was confirmed but the product link is missing. Check listing status without sending another transaction.", "上架已确认，但商品链接暂缺。请查询原上架状态，不要再次发送交易。"));
          }
          persistPendingListing(null, pending);
          setRegistrationStatus("");
          setListingMessage(t("NFT listed successfully!", "NFT 已成功上架！"));
          // Completion is driven by the verified server result, not a translated message or timer.
          void onComplete({productId, assetAddress: pending.asset.address, sellerWallet: pending.sellerWallet, price: pending.price});
          return;
        }
        if (data.record_status !== 0 || pending.step === "sync") {
          throw new Error(t("Listing state is not eligible to proceed.", "当前上架状态不允许继续。"));
        }
        // The verified chain result above takes precedence over wallet bridge
        // replies, including a missing or delayed acknowledgement.
        if (custodyReply.state === "acknowledged" && !pending.transferAcknowledgedAt) {
          pending = { ...pending, transferAcknowledgedAt: Date.now() };
          persistPendingListing(pending);
          setWalletConfirmation(false);
        } else if (custodyReply.state === "rejected") {
          // Preserve the attempt marker until expiry: an asynchronous chain
          // observation is not proof that a transaction never arrived.
          setWalletConfirmation(false);
          setRegistrationStatus(t("Wallet declined the request. Checking the existing listing before any retry.", "钱包拒绝了请求，正在核验原上架记录，暂不重试。"));
        } else if (custodyReply.state === "uncertain") {
          setWalletConfirmation(false);
        }
        const priorAttemptExpired = typeof pending.transferAttemptedAt === "number" &&
          Number.isFinite(pending.transferAttemptedAt) && Date.now() - pending.transferAttemptedAt >= 600000;
        const mayOfferRetry = priorAttemptExpired && !pending.transferAcknowledgedAt;
        if (!observeOnly && custodyReply.state === "none" && (!pending.transferAttemptedAt || mayOfferRetry)) {
          const live = await invokeListing(requestId,"nft-wallet-assets", { body: { wallet_address: pending.sellerWallet } });
          currentListing(pending, requestId);
          if (live.error || live.data?.success !== true || !Array.isArray(live.data.items) || !live.data.items.some((a: ListingNftAsset) => fixedListingAssetMatches(operation(requestId),pending.sellerWallet,a,normalize) && a.collection_authorized === true)) {
            throw new Error(t("The original NFT is not in the verified seller wallet.", "原 NFT 不在已验证卖家钱包资产列表中。"));
          }
          if (pending.transferAttemptedAt && !retryCustody) {
            setRetryCustodyAvailable(true);
            setRegistrationStatus(t("The previous wallet request expired and the NFT is still in your wallet. You may request a new custody confirmation; the original registration will not be paid again.", "此前钱包请求已过期，NFT 仍在你的钱包。可以重新请求托管确认，不会再次支付登记款。"));
            return;
          }
          if (pending.transferAttemptedAt && !mayOfferRetry) throw new Error("Previous wallet request is not eligible for retry.");
          retryCustody = false;
          pending = { ...pending, escrowId: data.escrow_id, step: "transfer" };
          persistPendingListing(pending);
          currentListing(pending, requestId);
          setRegistrationStatus(t(
            "Confirm NFT custody in your wallet. The NFT will be publicly listed at " + pending.price + " GRAM.",
            "请在钱包确认 NFT 托管。商品将以 " + pending.price + " GRAM 公开出售。"
          ));
          const payload = buildNftEscrowTransferPayload(BigInt(pending.queryId), pending.escrowAddress, pending.sellerWallet);
          const destination = Address.parse(pending.asset.address).toString({ bounceable: true, testOnly: false });
          await verifyListingBeforeWallet(requestId);
          currentListing(pending, requestId);
          pending = { ...pending, transferAttemptedAt: Date.now(), transferAcknowledgedAt: undefined };
          persistPendingListing(pending);
          // The wallet bridge is not the source of truth for custody.
          // Start exactly one wallet request; immediately observe the chain.
          // Late bridge replies update only this local observation object.
          custodyReply.state = "waiting";
          setWalletConfirmation(true);
          void withWalletTimeout(tonConnectUI.sendTransaction({
            validUntil: Math.floor(Date.now() / 1000) + 300, network: "-239", from: pending.sellerWallet,
            messages: [{ address: destination, amount: MARKETPLACE_V2_NFT_TRANSFER_MESSAGE_VALUE.toString(), payload }],
          }, { modals: [], notifications: [] })).then(
            () => { custodyReply.state = "acknowledged"; },
            (cause: unknown) => { custodyReply.state = cause instanceof Error && cause.name === "UserRejectsError" ? "rejected" : "uncertain"; },
          );
          // Do not await the wallet's acknowledgement before reading Escrow.
          attempt = -1;
        }
        setRegistrationStatus(t("Waiting for NFT custody confirmation…", "正在等待链上确认，请保持页面打开……"));
      }
      await new Promise<void>(resolve => setTimeout(resolve, 3000));
    }
    currentListing(pending, requestId);
    setRegistrationStatus(t("Custody is not confirmed yet. Check status again without repeating payment.", "托管尚未确认，可重新查询状态，不会重复付款。"));
  }

  async function continueListing(pending: PendingListing, retryCustody = false, observeOnly = false) {
    if (busyRef.current || !isWalletVerified || walletVerification?.address !== pending.sellerWallet) return;
    const requestId = ++publishRequestRef.current;
    busyRef.current = true;
    stopRequestedRef.current = false;
    setPublishing(true);
    resetListingFeedback();
    setPendingListing(pending);
    try {
      pending=structuredClone(pending);
      beginOperation(requestId,pending.asset,pending.price,pending.chainVersion==="v4-mainnet"?parseUnifiedSaleTerms(pending.saleTerms):undefined);
      currentListing(pending,requestId);
      if(pending.chainVersion==="v4-mainnet")await advanceV4Listing(pending,requestId);
      else await advanceListing(pending, requestId, retryCustody, observeOnly);
    } catch (error) {
      if (requestId === publishRequestRef.current) {
        setPublishError(error instanceof Error ? error.message : t("Unable to continue listing.", "无法继续上架。"));
      }
    } finally {
      finishOperation(requestId);
      if (requestId === publishRequestRef.current) { busyRef.current = false; setPublishing(false); setWalletConfirmation(false); }
    }
  }

  function resetListingFeedback() {
    setPublishError(""); setListingMessage(""); setRegistrationStatus(""); setRetryCustodyAvailable(false);
  }

  function stopListing() { stopRequestedRef.current = true; }

  return { listingScopeReady, listingPage, readListingAssets, hasObservedListingAsset, checkListingProof, publishing, walletConfirmation, publishError, listingMessage, registrationStatus, pendingListing, getPendingListing, getRecoverableAssets, handlePublish, continueListing, resetListingFeedback, retryCustodyAvailable, stopListing };
}
