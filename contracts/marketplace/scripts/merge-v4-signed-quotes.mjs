// Final unified V4 only. V3 and historical candidates retain their ABI.
// Fixed TON purchases retain their old message. Anchored purchases use an
// explicitly distinct signed message with the SAME generated order logic.
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
export function integrateSignedQuotes(dest){
 const read=p=>readFileSync(join(dest,p),"utf8"),write=(p,s)=>writeFileSync(join(dest,p),s);
 function replace(s,a,b){if(s.split(a).length!==2)throw Error("Signed quote source mismatch: "+a.slice(0,100));return s.replace(a,()=>b);}
 let t=read("contracts/types.tolk");
 t=replace(t,"    rateExpiresAtV4: uint32 = 0\n}","    rateExpiresAtV4: uint32 = 0\n    quotePublicKeyV4: uint256 = 0\n    quoteNetworkV4: int32 = -3\n}");
 t+="\n"+`
struct (0x71b0020C) SetQuoteKeyV4 {
    expectedKey: uint256
    newKey: uint256
}
struct SignedAnchorQuoteV4 {
    domain: uint32
    network: int32
    marketplace: address
    buyer: address
    productId: uint64
    anchorMicros: uint64
    listingExpiry: uint32
    queryId: uint64
    deadline: uint32
    rateMicros: uint64
    observedAt: uint32
    feeBps: uint16
}
struct (0x71b0020D) BuyAnchoredV4 {
    productId: uint64
    expectedPrice: coins
    queryId: uint64
    deadline: uint32
    quote: Cell<SignedAnchorQuoteV4>
    signature: cell
}
`;
 write("contracts/types.tolk",t);
 let m=read("contracts/MarketplaceReserveV3.tolk");
 m=replace(m,"    | SetPriceOracleV4\n    | UpdateTonUsdtRateV4\n","    | SetQuoteKeyV4\n    | BuyAnchoredV4\n");
 const begin=m.indexOf("        SetPriceOracleV4 => {"),end=m.indexOf("        ChangeListingTermsV4 => {",begin);
 if(begin<0||end<=begin)throw Error("Legacy oracle case missing");
 m=m.slice(0,begin)+`        SetQuoteKeyV4 => {
            var storage = MarketplaceReserveStorageV3.load();
            assert (in.senderAddress == storage.owner && in.valueCoins >= grams("0.02")) throw ErrorsV2.NotOwner;
            var purchase = storage.purchaseStorage.load();
            var payouts = purchase.payoutStorage.load();
            assert (payouts.quotePublicKeyV4 == msg.expectedKey && msg.expectedKey != msg.newKey) throw ErrorsV2.InvalidRelease;
            payouts.quotePublicKeyV4 = msg.newKey;
            purchase.payoutStorage = payouts.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.save();
        }

`+m.slice(end);
 m=replace(m,`            if (msg.newAnchorMicros > 0) {
                assert (payouts.rateExpiresAtV4 > now && msg.newPrice == anchoredPriceV4(msg.newAnchorMicros, payouts.tonRateMicrosV4)) throw ErrorsV2.InvalidRelease;
            }`,`            // The seller authorizes anchorMicros, not a stale TON conversion.
            // The display price cannot authorize an anchored purchase.`);
 const start=m.indexOf("        BuyProductV2 => {"),stop=m.indexOf("        EscrowReleaseFailedV2 => {",start);
 if(start<0||stop<=start)throw Error("Buy handler missing");
 const old=m.slice(start,stop);
 const policy=`            val termsStorage = purchase.payoutStorage.load();
            val termsEntry = termsStorage.listingTermsV4.get(product.id);
            if (termsEntry.isFound) {
                val terms = ListingTermsV4.fromCell(termsEntry.loadValue());
                assert (terms.expiresAt == 0 || blockchain.now() < terms.expiresAt) throw ErrorsV2.InvalidPurchase;
                if (terms.anchorMicros > 0) {
                    assert (termsStorage.rateExpiresAtV4 > blockchain.now()) throw ErrorsV2.InvalidPurchase;
                    product.price = anchoredPriceV4(terms.anchorMicros, termsStorage.tonRateMicrosV4);
                }
            }
            assert (msg.expectedPrice == product.price) throw ErrorsV2.InvalidPurchase;`;
 const fixed=replace(old,policy,`            val termsEntry = purchase.payoutStorage.load().listingTermsV4.get(product.id);
            if (termsEntry.isFound) {
                val terms = ListingTermsV4.fromCell(termsEntry.loadValue());
                assert (terms.anchorMicros == 0 && (terms.expiresAt == 0 || blockchain.now() < terms.expiresAt)) throw ErrorsV2.InvalidPurchase;
            }
            assert (msg.expectedPrice == product.price) throw ErrorsV2.InvalidPurchase;`);
 let signed=replace(old,"        BuyProductV2 => {","        BuyAnchoredV4 => {");
 signed=replace(signed,policy,`            val termsStorage = purchase.payoutStorage.load();
            val termsEntry = termsStorage.listingTermsV4.get(product.id);
            assert (termsEntry.isFound && termsStorage.quotePublicKeyV4 != 0) throw ErrorsV2.InvalidPurchase;
            val terms = ListingTermsV4.fromCell(termsEntry.loadValue());
            val q = msg.quote.load();
            val now = blockchain.now();
            assert (terms.anchorMicros > 0 && (terms.expiresAt == 0 || now < terms.expiresAt)) throw ErrorsV2.InvalidPurchase;
            assert (q.domain == 0x56345131 && q.network == termsStorage.quoteNetworkV4 &&
                q.marketplace == contract.getAddress() && q.buyer == in.senderAddress &&
                q.productId == product.id && q.anchorMicros == terms.anchorMicros &&
                q.listingExpiry == terms.expiresAt && q.queryId == msg.queryId &&
                q.deadline == msg.deadline && q.feeBps == storage.feeBpsV4 &&
                q.rateMicros > 0 && q.rateMicros <= 1000000000 &&
                q.observedAt <= now && now <= q.observedAt + 90 &&
                q.deadline >= now && q.deadline <= q.observedAt + 90) throw ErrorsV2.InvalidPurchase;
            val sig = msg.signature.beginParse();
            assert (sig.remainingBitsCount() == 512 && sig.remainingRefsCount() == 0) throw ErrorsV2.InvalidPurchase;
            assert (isSignatureValid(msg.quote.hash(), sig, termsStorage.quotePublicKeyV4)) throw ErrorsV2.InvalidPurchase;
            product.price = anchoredPriceV4(terms.anchorMicros, q.rateMicros);
            assert (msg.expectedPrice == product.price) throw ErrorsV2.InvalidPurchase;`);
 m=m.slice(0,start)+fixed+signed+m.slice(stop);
 m=replace(m,`    if (payouts.rateExpiresAtV4 <= blockchain.now() || payouts.tonRateMicrosV4 == 0) { return 0; }
    return anchoredPriceV4(terms.anchorMicros, payouts.tonRateMicrosV4);`,`    // Anchored display prices are obtained from the off-chain quote service.
    // Zero means no unsigned executable price.
    return 0;`);
 m+="\nget fun quotePublicKeyV4(): uint256 { return MarketplaceReserveStorageV3.load().purchaseStorage.load().payoutStorage.load().quotePublicKeyV4; }\nget fun quoteNetworkV4(): int32 { return MarketplaceReserveStorageV3.load().purchaseStorage.load().payoutStorage.load().quoteNetworkV4; }\nget fun signedQuoteProtocolV4(): uint16 { return 1; }\n";
 write("contracts/MarketplaceReserveV3.tolk",m);
 let test=read("tests/single-approval-v4.test.tolk");
 const a=test.indexOf('    expect(net.send(owner.address, createMessage({bounce: true, value: grams("0.05"), dest: marketplace.address, body: SetPriceOracleV4');
 const b=test.indexOf('    expect(net.send(seller.address, createMessage({bounce: true, value: grams("0.05"), dest: marketplace.address, body: ChangeListingTermsV4',a);
 if(a<0||b<=a)throw Error("Legacy oracle test missing");
 test=test.slice(0,a)+`    val quoteKey = crypto.generateKeyPair();
    expect(net.send(attacker.address, createMessage({bounce: true, value: grams("0.05"), dest: marketplace.address, body: SetQuoteKeyV4 {expectedKey: 0, newKey: quoteKey.publicKey}}))).toHaveFailedTx({to: marketplace.address, exitCode: ErrorsV2.NotOwner});
    expect(net.send(owner.address, createMessage({bounce: true, value: grams("0.05"), dest: marketplace.address, body: SetQuoteKeyV4 {expectedKey: 0, newKey: quoteKey.publicKey}}))).toHaveSuccessfulTx({to: marketplace.address});
`+test.slice(b);
 test=replace(test,'expect(net.runGetMethod<int>(marketplace.address, "listingEffectivePriceV4", [2])).toEqual(grams("6"));','expect(net.runGetMethod<int>(marketplace.address, "listingEffectivePriceV4", [2])).toEqual(0);');
 test=replace(test,'    val purchase = marketplace.sendBuyProductV2(buyer.address, 2, grams("6"), 8001, testing.getNow() + 600, {value: grams("6.2")});',`    // An old-style direct payment cannot buy an anchored product.
    expect(marketplace.sendBuyProductV2(buyer.address, 2, grams("6"), 8001, testing.getNow()+60, {value: grams("6.2")})).toHaveFailedTx({to: marketplace.address, exitCode: ErrorsV2.InvalidPurchase});
    val qt = testing.getNow();
    val quote = SignedAnchorQuoteV4 {domain: 0x56345131, network: -3, marketplace: marketplace.address, buyer: buyer.address, productId: 2, anchorMicros: 24000000, listingExpiry: now+600, queryId: 8001, deadline: qt+60, rateMicros: 4000000, observedAt: qt, feeBps: 0}.toCell();
    val signature = beginCell().storeSlice(crypto.sign(quoteKey.privateKey, quote)).endCell();
    val bad = crypto.generateKeyPair();
    val badSignature = beginCell().storeSlice(crypto.sign(bad.privateKey, quote)).endCell();
    expect(net.send(buyer.address, createMessage({bounce: true, value: grams("6.2"), dest: marketplace.address, body: BuyAnchoredV4 {productId: 2, expectedPrice: grams("6"), queryId: 8001, deadline: qt+60, quote, signature: badSignature}}))).toHaveFailedTx({to: marketplace.address, exitCode: ErrorsV2.InvalidPurchase});
    expect(net.send(attacker.address, createMessage({bounce: true, value: grams("6.2"), dest: marketplace.address, body: BuyAnchoredV4 {productId: 2, expectedPrice: grams("6"), queryId: 8001, deadline: qt+60, quote, signature}}))).toHaveFailedTx({to: marketplace.address, exitCode: ErrorsV2.InvalidPurchase});
    expect(marketplace.orderV2(1) == null).toEqual(true);
    val purchase = net.send(buyer.address, createMessage({bounce: true, value: grams("6.2"), dest: marketplace.address, body: BuyAnchoredV4 {productId: 2, expectedPrice: grams("6"), queryId: 8001, deadline: qt+60, quote, signature}}));`);
 write("tests/single-approval-v4.test.tolk",test);
}
