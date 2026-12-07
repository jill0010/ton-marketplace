// Applied only to the unified emulator candidate, after custody-first recovery and sale policy.
// Historical V3 and the previous V4 testnet/production candidate remain byte-for-byte unchanged.
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
export function integrateInitialSaleTerms(dest){
 const read=p=>readFileSync(join(dest,p),"utf8"),write=(p,s)=>writeFileSync(join(dest,p),s);
 function replace(s,a,b){if(s.split(a).length!==2)throw Error("Unified initial terms source mismatch: "+a.slice(0,100));return s.replace(a,()=>b);}
 let types=read("contracts/types.tolk");
 types=replace(types,"struct (0x71b00400) SingleApprovalPayloadV4 {\n    collection: address\n    itemIndex: uint256\n    kind: uint8\n    price: coins\n}","struct (0x71b00405) SingleApprovalPayloadV4 {\n    collection: address\n    itemIndex: uint256\n    kind: uint8\n    price: coins\n    expiresAt: uint32 = 0\n    anchorMicros: uint64 = 0\n}\n\nstruct SingleApprovalListingExtraV4 {\n    itemIndex: uint256\n    kind: uint8\n    price: coins\n    expiresAt: uint32 = 0\n    anchorMicros: uint64 = 0\n}");
 types=replace(types,"struct (0x71b00401) RegisterSingleApprovalV4 {\n    escrowId: uint64\n    nftItem: address\n    seller: address\n    collection: address\n    extra: Cell<PublishProductV2Extra>\n}","struct (0x71b00406) RegisterSingleApprovalV4 {\n    escrowId: uint64\n    nftItem: address\n    seller: address\n    collection: address\n    extra: Cell<SingleApprovalListingExtraV4>\n}");
 types=replace(types,"    quarantinedSingleApprovalV4: map<address, address>\n}","    quarantinedSingleApprovalV4: map<address, address>\n    pendingSaleTermsV4: map<uint64, Cell<ListingTermsV4>> = []\n}");
 types=replace(types,"    singleApprovalReceipts: map<uint64, uint64>\n","    singleApprovalReceipts: map<uint64, uint64>\n    originalListingExtraV4: map<uint64, Cell<SingleApprovalListingExtraV4>> = []\n");
 write("contracts/types.tolk",types);
 let e=read("contracts/NFTEscrowV2.tolk");
 e=replace(e,"fun sendSingleApprovalRegistrationV4(marketplace: address, record: NFTEscrowV2Record, price: coins) {","fun sendSingleApprovalRegistrationV4(marketplace: address, record: NFTEscrowV2Record, price: coins, terms: ListingTermsV4) {");
 e=replace(e,"extra: PublishProductV2Extra {itemIndex: extra.itemIndex, kind: extra.kind, price}.toCell(),","extra: SingleApprovalListingExtraV4 {itemIndex: extra.itemIndex, kind: extra.kind, price, expiresAt: terms.expiresAt, anchorMicros: terms.anchorMicros}.toCell(),");
 e=replace(e,'val canList = approved.isFound && approved.loadValue() == 1 && itemCode.kind == data.kind && data.price > 0 && in.valueCoins >= grams("0.2");','val now = blockchain.now();\n            val validTerms = data.price > 0 && data.price <= 1000000000000000000 && data.anchorMicros <= 1000000000000000 && (data.expiresAt == 0 || (data.expiresAt > now && data.expiresAt <= now + 31536000));\n            val canList = approved.isFound && approved.loadValue() == 1 && itemCode.kind == data.kind && validTerms && in.valueCoins >= grams("0.2");');
 e=replace(e,"                collections.singleApprovalPrices.set(escrowId, data.price);","                collections.singleApprovalPrices.set(escrowId, data.price);\n                collections.pendingSaleTermsV4.set(escrowId, ListingTermsV4 {expiresAt: data.expiresAt, anchorMicros: data.anchorMicros}.toCell());");
 e=replace(e,"sendSingleApprovalRegistrationV4(storage.marketplace, record, data.price);","sendSingleApprovalRegistrationV4(storage.marketplace, record, data.price, ListingTermsV4 {expiresAt: data.expiresAt, anchorMicros: data.anchorMicros});");
 e=replace(e,"                collections.singleApprovalPrices.delete(msg.escrowId);","                assert (collections.pendingSaleTermsV4.get(msg.escrowId).isFound) throw ErrorsV2.InvalidReleaseConfirmation;\n                collections.singleApprovalPrices.delete(msg.escrowId);\n                collections.pendingSaleTermsV4.delete(msg.escrowId);");
 e=replace(e,"                val price = callbacks.collectionStorage.load().singleApprovalPrices.get(msg.escrowId);\n                assert (price.isFound) throw ErrorsV2.InvalidRelease;\n                sendSingleApprovalRegistrationV4(storage.marketplace, record, price.loadValue());","                val collections = callbacks.collectionStorage.load();\n                val price = collections.singleApprovalPrices.get(msg.escrowId);\n                val terms = collections.pendingSaleTermsV4.get(msg.escrowId);\n                assert (price.isFound && terms.isFound) throw ErrorsV2.InvalidRelease;\n                sendSingleApprovalRegistrationV4(storage.marketplace, record, price.loadValue(), ListingTermsV4.fromCell(terms.loadValue()));");
 write("contracts/NFTEscrowV2.tolk",e);
 let m=read("contracts/MarketplaceReserveV3.tolk");
 m=replace(m,"msg.escrowId > 0 && extra.price > 0 && (extra.kind","msg.escrowId > 0 && extra.price > 0 && extra.price <= 1000000000000000000 && extra.anchorMicros <= 1000000000000000 && (extra.kind");
 m=replace(m,"product.escrowId == msg.escrowId && product.price == extra.price && productExtra.collection","product.escrowId == msg.escrowId && productExtra.collection");
 m=replace(m,"                // Permanently consume the receipt, including after sale or delist.","                val original = payouts.originalListingExtraV4.get(msg.escrowId);\n                assert (original.isFound && original.loadValue().hash() == msg.extra.hash()) throw ErrorsV2.InvalidRelease;\n                // Permanently consume the receipt, including after sale or delist.");
 m=replace(m,"                payouts.singleApprovalReceipts.set(msg.escrowId, productId);","                payouts.singleApprovalReceipts.set(msg.escrowId, productId);\n                payouts.originalListingExtraV4.set(msg.escrowId, msg.extra);\n                payouts.listingTermsV4.set(productId, ListingTermsV4 {expiresAt: extra.expiresAt, anchorMicros: extra.anchorMicros}.toCell());");
 // An anchored listing is never bought using its original TON display price.
 // The oracle can be unavailable when custody is accepted. The effective
 // quote is then zero/unavailable until a fresh authorized rate is installed.
 m+="\nget fun unifiedListingProtocolV4(): uint16 { return 1; }\nget fun originalListingExtraCellV4(escrowId: uint64): cell? {\n    val entry = MarketplaceReserveStorageV3.load().purchaseStorage.load().payoutStorage.load().originalListingExtraV4.get(escrowId);\n    if (!entry.isFound) { return null; }\n    return entry.loadValue();\n}\n";
 write("contracts/MarketplaceReserveV3.tolk",m);
 e=read("contracts/NFTEscrowV2.tolk");
 e+="\nget fun unifiedListingProtocolV4(): uint16 { return 1; }\n";
 write("contracts/NFTEscrowV2.tolk",e);
 let test=read("tests/single-approval-v4.test.tolk");
 test=test.replaceAll("extra: PublishProductV2Extra {itemIndex, kind: 3, price: grams(\"4\")}.toCell()","extra: SingleApprovalListingExtraV4 {itemIndex, kind: 3, price: grams(\"4\")}.toCell()");
 test=replace(test,'    val relistPayload = beginCell().storeUint(1, 1).storeRef(SingleApprovalPayloadV4 {\n        collection: owner.address, itemIndex, kind: 3, price: grams("6"),','    val saleExpiry = testing.getNow()+900;\n    val relistPayload = beginCell().storeUint(1, 1).storeRef(SingleApprovalPayloadV4 {\n        collection: owner.address, itemIndex, kind: 3, price: grams("6"), expiresAt: saleExpiry, anchorMicros: 24000000,');
 test=replace(test,'    expect(marketplace.productV2(2)!!.escrowId).toEqual(5);','    expect(marketplace.productV2(2)!!.escrowId).toEqual(5);\n    expect(net.runGetMethod<int>(marketplace.address, "listingAnchorMicrosV4", [2])).toEqual(24000000);\n    expect(net.runGetMethod<int>(marketplace.address, "listingExpiryV4", [2])).toEqual(saleExpiry);\n    expect(net.runGetMethod<int>(marketplace.address, "listingEffectivePriceV4", [2])).toEqual(0);');
 test=replace(test,"productId: 2, expectedExpiry: 0, expectedAnchorMicros: 0, newExpiry: now+600, newAnchorMicros: 24000000","productId: 2, expectedExpiry: saleExpiry, expectedAnchorMicros: 24000000, newExpiry: now+600, newAnchorMicros: 24000000");
 test=replace(test,'    // Stale price must fail before funding or NFT delivery.',`    // Replay after seller changes terms: immutable original receipt is
    // acknowledged without resetting the mutable listing policy.
    val original = net.send(escrow.address, createMessage({
        bounce: true, value: grams("0.1"), dest: marketplace.address,
        body: RegisterSingleApprovalV4 {escrowId: 5, nftItem, seller: seller.address, collection: owner.address,
            extra: SingleApprovalListingExtraV4 {itemIndex, kind: 3, price: grams("6"), expiresAt: saleExpiry, anchorMicros: 24000000}.toCell()},
    }));
    expect(original).toHaveSuccessfulTx({to: marketplace.address});
    expect(net.runGetMethod<int>(marketplace.address, "listingExpiryV4", [2])).toEqual(now+600);
    val altered = net.send(escrow.address, createMessage({
        bounce: true, value: grams("0.1"), dest: marketplace.address,
        body: RegisterSingleApprovalV4 {escrowId: 5, nftItem, seller: seller.address, collection: owner.address,
            extra: SingleApprovalListingExtraV4 {itemIndex, kind: 3, price: grams("6"), expiresAt: 0, anchorMicros: 0}.toCell()},
    }));
    expect(altered).toHaveFailedTx({to: marketplace.address, exitCode: ErrorsV2.InvalidRelease});
    // Stale price must fail before funding or NFT delivery.`);
 write("tests/single-approval-v4.test.tolk",test);
}
