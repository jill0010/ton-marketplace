import "@acton/build"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"

import "@contracts/MarketplaceReserveV3"
import "@contracts/types"
import "@wrappers/MarketplaceV2.gen"
import "@wrappers/NFTEscrowV2.gen"

// Preseed the exact pending registration in both contracts. The NFT address
// is a treasury stand-in; ownership/excess messages below are emulator
// fixtures, not proof of real Telegram Item ownership or deployment readiness.
fun setupV4Listing(conflict: bool): (MarketplaceV2, NFTEscrowV2, address, address, address) {
    val owner = testing.treasury("v4ListingOwner").address;
    val seller = testing.treasury("v4ListingSeller").address;
    val attacker = testing.treasury("v4ListingAttacker").address;
    val nft = testing.treasury("v4ListingNft").address;
    val collection = testing.treasury("v4ListingCollection").address;
    var marketStorage = MarketplaceReserveStorageV3 {
        owner, escrow: owner, escrowConfigured: false,
        nextProductId: 2, nextQueryId: 2,
        products: [], assetListings: [], queryToProduct: [],
        purchaseStorage: MarketplaceReservePurchaseStorageV3 {
            coordinator: owner, coordinatorConfigured: false, reserves: [],
            schemaVersion: 3, treasury: owner, treasuryConfigured: false,
            nextOrderId: 1, nextOperationId: 1, refundQueryToProduct: [],
            orders: MarketplaceV2OrderStorage {
                orders: [], productToOrder: [], paymentQueryToOrder: [], refundQueryToOrder: [],
            }.toCell(),
            payoutStorage: MarketplaceV2PayoutStorage {
                payouts: [], payoutQueryToOperation: [],
            }.toCell(),
        }.toCell(),
    };
    marketStorage.products.set(1, MarketplaceV2Product {
        id: 1, seller, nftItem: nft, price: grams("265"), escrowId: 0,
        queryId: 1, refundQueryId: 0, status: 1, createdAt: 0,
        extra: MarketplaceV2ProductExtra {collection, itemIndex: 7, kind: 1}.toCell(),
    }.toCell());
    marketStorage.assetListings.set(nft, 1);
    marketStorage.queryToProduct.set(1, 1);
    if (conflict) {
        var old = MarketplaceV2Product.fromCell(marketStorage.products.get(1).loadValue());
        old.status = 5;
        old.escrowId = 1;
        marketStorage.products.set(1, old.toCell());
        var newer = old;
        newer.id = 2;
        newer.queryId = 2;
        newer.escrowId = 0;
        newer.status = 1;
        marketStorage.products.set(2, newer.toCell());
        marketStorage.assetListings.set(nft, 2);
        marketStorage.queryToProduct.set(2, 2);
        marketStorage.nextProductId = 3;
        marketStorage.nextQueryId = 3;
    }
    val state: ContractState = {code: build("MarketplaceReserveV3"), data: marketStorage.toCell()};
    val marketAddress = AutoDeployAddress {workchain: 0, stateInit: state}.calculateAddress();
    val market = MarketplaceV2 {address: marketAddress, stateInit: state};

    var escrowStorage = NFTEscrowV2Storage {
        owner, marketplace: marketAddress, records: [], assetToEscrow: [],
        nextEscrowId: 2, queryToEscrow: [],
        callbacks: NFTEscrowV2CallbackStorage {
            depositCallbacks: [],
            releaseStorage: NFTEscrowV2ReleaseCallbackStorage {
                pendingReleases: [], releaseCallbacks: [], releaseFailureCallbacks: [],
            }.toCell(),
            refundStorage: NFTEscrowV2RefundCallbackStorage {
                pendingRefunds: [], refundCallbacks: [],
            }.toCell(),
            collectionStorage: NFTEscrowV2CollectionStorage {
                collections: [], collectionItemCodes: [],
            }.toCell(),
        }.toCell(),
    };
    escrowStorage.records.set(1, NFTEscrowV2Record {
        escrowId: 1, nftItem: nft, seller, productId: 1, status: 0, queryId: 1,
        extra: NFTEscrowV2RecordExtra {collection, itemIndex: 7, kind: 1}.toCell(),
    }.toCell());
    escrowStorage.assetToEscrow.set(nft, 1);
    escrowStorage.queryToEscrow.set(1, 1);
    if (conflict) {
        var old = NFTEscrowV2Record.fromCell(escrowStorage.records.get(1).loadValue());
        old.status = 6;
        escrowStorage.records.set(1, old.toCell());
        var newer = old;
        newer.escrowId = 2;
        newer.productId = 2;
        newer.queryId = 2;
        newer.status = 0;
        escrowStorage.records.set(2, newer.toCell());
        escrowStorage.assetToEscrow.set(nft, 2);
        escrowStorage.queryToEscrow.set(2, 2);
        escrowStorage.nextEscrowId = 3;
    }
    val escrow = NFTEscrowV2.fromStorage(escrowStorage);
    expect(escrow.deploy(owner, {value: grams("0.5")})).toHaveSuccessfulDeploy({to: escrow.address});
    expect(net.send(owner, createMessage({
        bounce: false, value: grams("0.5"), dest: AutoDeployAddress {workchain: 0, stateInit: state},
    }))).toHaveSuccessfulDeploy({to: marketAddress});
    expect(market.sendSetMarketplaceV2Escrow(owner, escrow.address, {value: grams("0.05")})).toHaveSuccessfulTx();
    return (market, escrow, seller, attacker, nft);
}

get fun `test V4 seller-only price change and pending cancellation unlock both indexes`() {
    val (market, escrow, seller, attacker, nft) = setupV4Listing(false);
    expect(net.send(attacker, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: ChangeListingPriceV4 {productId: 1, expectedPrice: grams("265"), newPrice: grams("100")},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.InvalidRelease});
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: ChangeListingPriceV4 {productId: 1, expectedPrice: grams("265"), newPrice: grams("100")},
    }))).toHaveSuccessfulTx({to: market.address});
    expect(market.productV2(1)!!.price).toEqual(grams("100"));
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: ChangeListingPriceV4 {productId: 1, expectedPrice: grams("265"), newPrice: grams("300")},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.InvalidRelease});
    expect(net.send(attacker, createMessage({
        bounce: true, value: grams("0.2"), dest: market.address,
        body: CancelPendingListingV4 {productId: 1},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.InvalidRefund});
    expect(net.send(attacker, createMessage({
        bounce: true, value: grams("0.08"), dest: escrow.address,
        body: CancelPendingEscrowV4 {productId: 1, queryId: 1, nftItem: nft, seller},
    }))).toHaveFailedTx({to: escrow.address, exitCode: ErrorsV2.InvalidRefund});
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.2"), dest: market.address,
        body: CancelPendingListingV4 {productId: 1},
    }))).toHaveSuccessfulTx({to: market.address});
    expect(market.productV2(1)!!.status).toEqual(5);
    expect(escrow.escrowRecordV2(1)!!.status).toEqual(6);
    expect(market.assetProductIdV2(nft) == null).toEqual(true);
    expect(escrow.assetEscrowIdV2(nft) == null).toEqual(true);
    expect(escrow.escrowIdForQueryV2(1)).toEqual(1);
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: ChangeListingPriceV4 {productId: 1, expectedPrice: grams("100"), newPrice: grams("300")},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.InvalidRelease});
}

get fun `test V4 cancelled query accepts late matching notification without opening a sale and returns to seller`() {
    val (market, escrow, seller, attacker, nft) = setupV4Listing(false);
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.2"), dest: market.address,
        body: CancelPendingListingV4 {productId: 1},
    }))).toHaveSuccessfulTx({to: market.address});
    val payload = beginCell().storeUint(1, 1)
        .storeRef(beginCell().storeUint(0x53564950, 32).storeUint(1, 64).endCell()).endCell();
    expect(net.send(attacker, createMessage({
        bounce: true, value: grams("0.05"), dest: escrow.address,
        body: NftOwnershipAssigned {queryId: 1, prevOwner: seller, forwardPayload: payload.beginParse()},
    }))).toHaveFailedTx({to: escrow.address, exitCode: ErrorsV2.InvalidRelease});
    expect(net.send(nft, createMessage({
        bounce: true, value: grams("0.05"), dest: escrow.address,
        body: NftOwnershipAssigned {queryId: 1, prevOwner: seller, forwardPayload: payload.beginParse()},
    }))).toHaveSuccessfulTx({to: escrow.address});
    expect(escrow.escrowRecordV2(1)!!.status).toEqual(7);
    expect(market.productV2(1)!!.status).toEqual(5);
    expect(net.send(attacker, createMessage({
        bounce: true, value: grams("0.2"), dest: escrow.address,
        body: RecoverLateListingDepositV4 {escrowId: 1, recoveryQueryId: 9223372036854775808},
    }))).toHaveFailedTx({to: escrow.address, exitCode: ErrorsV2.InvalidRefund});
    val recovery = net.send(seller, createMessage({
        bounce: true, value: grams("0.2"), dest: escrow.address,
        body: RecoverLateListingDepositV4 {escrowId: 1, recoveryQueryId: 9223372036854775808},
    }));
    expect(recovery).toHaveSuccessfulTx({to: escrow.address});
    expect(recovery).toHaveSuccessfulTx<NftTransfer>({from: escrow.address, to: nft});
    expect(escrow.escrowRecordV2(1)!!.status).toEqual(8);
    expect(net.send(nft, createMessage({
        bounce: true, value: grams("0.05"), dest: escrow.address,
        body: NftExcesses {queryId: 9223372036854775808},
    }))).toHaveSuccessfulTx({to: escrow.address});
    expect(escrow.escrowRecordV2(1)!!.status).toEqual(6);
    expect(market.productV2(1)!!.status).toEqual(5);
}

get fun `test V4 late custody cannot recover across a newer pending listing`() {
    val (market, escrow, seller, _, nft) = setupV4Listing(true);
    val oldPayload = beginCell().storeUint(1, 1)
        .storeRef(beginCell().storeUint(0x53564950, 32).storeUint(1, 64).endCell()).endCell();
    val newPayload = beginCell().storeUint(1, 1)
        .storeRef(beginCell().storeUint(0x53564950, 32).storeUint(2, 64).endCell()).endCell();
    expect(net.send(nft, createMessage({
        bounce: true, value: grams("0.05"), dest: escrow.address,
        body: NftOwnershipAssigned {queryId: 1, prevOwner: seller, forwardPayload: oldPayload.beginParse()},
    }))).toHaveSuccessfulTx({to: escrow.address});
    expect(escrow.escrowRecordV2(1)!!.status).toEqual(7);
    expect(escrow.assetEscrowIdV2(nft)).toEqual(2);
    expect(net.send(nft, createMessage({
        bounce: true, value: grams("0.05"), dest: escrow.address,
        body: NftOwnershipAssigned {queryId: 2, prevOwner: seller, forwardPayload: newPayload.beginParse()},
    }))).toHaveFailedTx({to: escrow.address, exitCode: ErrorsV2.InvalidRelease});
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.2"), dest: escrow.address,
        body: RecoverLateListingDepositV4 {escrowId: 1, recoveryQueryId: 9223372036854775808},
    }))).toHaveFailedTx({to: escrow.address, exitCode: ErrorsV2.InvalidRefund});
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.2"), dest: market.address,
        body: CancelPendingListingV4 {productId: 2},
    }))).toHaveSuccessfulTx({to: market.address});
    expect(market.productV2(2)!!.status).toEqual(5);
    expect(escrow.escrowRecordV2(2)!!.status).toEqual(6);
    expect(escrow.assetEscrowIdV2(nft)).toEqual(1);
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.2"), dest: escrow.address,
        body: RecoverLateListingDepositV4 {escrowId: 1, recoveryQueryId: 9223372036854775808},
    }))).toHaveSuccessfulTx({to: escrow.address});
    expect(escrow.escrowRecordV2(1)!!.status).toEqual(8);
    expect(net.send(nft, createMessage({
        bounce: true, value: grams("0.05"), dest: escrow.address,
        body: NftExcesses {queryId: 9223372036854775808},
    }))).toHaveSuccessfulTx({to: escrow.address});
    expect(escrow.assetEscrowIdV2(nft) == null).toEqual(true);
    expect(escrow.escrowRecordV2(1)!!.status).toEqual(6);
}
