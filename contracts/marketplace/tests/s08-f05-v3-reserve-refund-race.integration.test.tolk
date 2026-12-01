import "@acton/build"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"

import "@contracts/MarketplaceReserveV3"
import "@contracts/ReserveCoordinatorV3"
import "@contracts/ReserveVaultV3"
import "@contracts/types"
import "@wrappers/MarketplaceV2.gen"

fun setupF05V3Race(): (MarketplaceV2, address, address, address, address, address, address) {
    val owner = testing.treasury("f05V3RaceOwner");
    val seller = testing.treasury("f05V3RaceSeller");
    val escrow = testing.treasury("f05V3RaceEscrow");
    val treasury = testing.treasury("f05V3RaceTreasury");
    val buyer = testing.treasury("f05V3RaceBuyer");
    val nft = testing.treasury("f05V3RaceNft").address;
    val collection = testing.treasury("f05V3RaceCollection").address;
    val marketStorage = MarketplaceReserveStorageV3 {
        owner: owner.address,
        escrow: owner.address,
        escrowConfigured: false,
        nextProductId: 1,
        nextQueryId: 1,
        products: [],
        assetListings: [],
        queryToProduct: [],
        purchaseStorage: MarketplaceReservePurchaseStorageV3 {
            coordinator: owner.address,
            coordinatorConfigured: false,
            reserves: [],
            schemaVersion: 3,
            treasury: owner.address,
            treasuryConfigured: false,
            nextOrderId: 1,
            nextOperationId: 1,
            refundQueryToProduct: [],
            orders: MarketplaceV2OrderStorage {
                orders: [], productToOrder: [], paymentQueryToOrder: [], refundQueryToOrder: [],
            }.toCell(),
            payoutStorage: MarketplaceV2PayoutStorage {
                payouts: [], payoutQueryToOperation: [],
            }.toCell(),
        }.toCell(),
    };
    val state: ContractState = {code: build("MarketplaceReserveV3"), data: marketStorage.toCell()};
    val marketAddress = AutoDeployAddress {workchain: 0, stateInit: state}.calculateAddress();
    val market = MarketplaceV2 {address: marketAddress, stateInit: state};
    val coordinatorState: ContractState = {
        code: build("ReserveCoordinatorV3"),
        data: ReserveCoordinatorStorageV3 {
            owner: owner.address,
            marketplace: marketAddress,
            verifier: owner.address,
            networkGlobalId: -3,
            vaultCode: build("Empty"),
            bindings: [],
        }.toCell(),
    };
    val coordinatorAddress = AutoDeployAddress {workchain: 0, stateInit: coordinatorState};
    expect(net.send(owner.address, createMessage({
        bounce: false, value: grams("0.25"), dest: coordinatorAddress,
    }))).toHaveSuccessfulDeploy({to: coordinatorAddress.calculateAddress()});
    expect(net.send(owner.address, createMessage({
        bounce: false, value: grams("0.5"), dest: AutoDeployAddress {workchain: 0, stateInit: state},
    }))).toHaveSuccessfulDeploy({to: marketAddress});
    expect(market.sendSetMarketplaceV2Escrow(
        owner.address, escrow.address, {value: grams("0.03")},
    )).toHaveSuccessfulTx();
    expect(market.sendSetMarketplaceV2Treasury(
        owner.address, treasury.address, {value: grams("0.03")},
    )).toHaveSuccessfulTx();
    expect(net.send(owner.address, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.03"), dest: marketAddress,
        body: SetReserveCoordinatorV3 { coordinator: coordinatorAddress.calculateAddress() },
    }))).toHaveSuccessfulTx({to: marketAddress});
    expect(market.sendPublishProductV2(
        seller.address, 1, 1, nft, collection, 7, 3, grams("4"), {value: grams("0.2")},
    )).toHaveSuccessfulTx();
    expect(net.send(escrow.address, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: marketAddress,
        body: EscrowDepositedV2 {
            escrowId: 1, productId: 1, nftItem: nft, seller: seller.address, queryId: 1,
        },
    }))).toHaveSuccessfulTx({to: marketAddress});
    expect(market.productV2(1)!!.status).toEqual(2);
    return (market, owner.address, seller.address, escrow.address, buyer.address, nft, coordinatorAddress.calculateAddress());
}

get fun `test F05 V3 direct coordinator rejection bounces allocation while reserve and order remain pending`() {
    val (market, _, _, escrow, buyer, _, coordinator) = setupF05V3Race();
    // Send a conflicting allocation from the configured Marketplace address to
    // occupy order ID 1. This leaves the funded binding at the coordinator,
    // so its authentic reply to the actual buyer order cannot be accepted.
    val conflict = net.send(market.address, createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.28"),
        dest: coordinator,
        body: AllocateReserveV3 {
            orderId: 1, buyer, paymentHash: 987654321,
        },
    }));
    expect(conflict).toHaveSuccessfulTx({to: coordinator});

    val purchase = market.sendBuyProductV2(
        buyer, 1, grams("4"), 1001, testing.getNow() + 600, {value: grams("4.2")},
    );
    expect(purchase).toHaveSuccessfulTx({to: market.address});
    // The coordinator refuses the duplicate order ID and RichBounce returns
    // to MarketplaceReserveV3. Without explicit recovery, the order is stranded.
    expect(purchase).toHaveFailedTx({to: coordinator, exitCode: 783});
    expect(purchase).toHaveBouncedTx({from: coordinator, to: market.address});
    val binding = net.runGetMethod<MarketplaceReserveBindingV3?>(
        market.address, "purchaseReserveV3", [1],
    )!!;
    expect(binding.status).toEqual(1);
    expect(binding.vault == null).toEqual(true);
    expect(market.orderV2(1)!!.status).toEqual(2);
    expect(market.orderV2(1)!!.deliveryStatus).toEqual(1);
    expect(market.productV2(1)!!.status).toEqual(3);
    expect(purchase.findTransaction({from: market.address, to: escrow}) == null).toEqual(true);
}

get fun `test F05 V3 failed vault allocation never releases NFT and requires seller return before refund`() {
    val (market, owner, seller, escrow, buyer, nft, coordinator) = setupF05V3Race();
    val result = market.sendBuyProductV2(
        buyer, 1, grams("4"), 1001, testing.getNow() + 600, {value: grams("4.2")},
    );
    expect(result).toHaveSuccessfulTx({to: market.address});
    expect(result).toHaveSuccessfulTx<ReserveAllocationFailedV3>({
        from: coordinator, to: market.address,
    });
    // The authentic coordinator failure arrives before any possible release.
    val order = market.orderV2(1)!!;
    val reserve = net.runGetMethod<MarketplaceReserveBindingV3?>(market.address, "purchaseReserveV3", [1])!!;
    expect(reserve.status).toEqual(3);
    expect(reserve.vault != null).toEqual(true);
    expect(order.status).toEqual(6);
    expect(order.deliveryStatus).toEqual(3);
    expect(order.refundStatus).toEqual(1);
    expect(market.productV2(1)!!.status).toEqual(6);
    val op = order.extra.load().operations.load();
    val refund = market.payoutV2(op.buyerRefundOperationId)!!;
    expect(refund.status).toEqual(0);
    expect(refund.amount).toEqual(grams("4.2"));
    // The escrow has not returned NFT; neither gross buyer refund nor reserve dispatch is allowed.
    // A failed reserve must initiate NFT seller return, not buyer release.
    expect(result).toHaveSuccessfulTx<RefundEscrowV2>({from: market.address, to: escrow});
    // A late funded callback cannot override a terminal failed reserve.
    expect(net.send(coordinator, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.01"), dest: market.address,
        body: ReserveAllocationConfirmedV3 {
            orderId: 1, paymentHash: reserve.paymentHash, vault: reserve.vault!!,
        },
    }))).toHaveFailedTx({to: market.address, exitCode: 743});
    expect(net.runGetMethod<MarketplaceReserveBindingV3?>(market.address, "purchaseReserveV3", [1])!!.status).toEqual(3);
    expect(market.payoutV2(op.buyerRefundOperationId)!!.status).toEqual(0);
    expect(net.send(escrow, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address,
        body: EscrowRefundedV2 {
            escrowId: 1, productId: 1, queryId: 6, nftItem: nft, seller,
        },
    }))).toHaveSuccessfulTx({to: market.address});
    expect(market.payoutV2(op.buyerRefundOperationId)!!.status).toEqual(2);
    expect(net.runGetMethod<MarketplaceReserveBindingV3?>(market.address, "purchaseReserveV3", [1])!!.status).toEqual(3);
    expect(market.orderV2(1)!!.refundStatus).toEqual(2);
    // Duplicate seller-return callback may re-ack, but must never create a second refund.
    val duplicate = net.send(escrow, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address,
        body: EscrowRefundedV2 {
            escrowId: 1, productId: 1, queryId: 6, nftItem: nft, seller,
        },
    }));
    expect(duplicate).toHaveSuccessfulTx({to: market.address});
    // Inspect the actual child transfer trace, not merely the final payout state.
    // A second BuyerRefundV2 would send money even if the status stayed at 2.
    expect(duplicate.findTransaction({from: market.address, to: buyer}) == null).toEqual(true);
    expect(market.payoutV2(op.buyerRefundOperationId)!!.status).toEqual(2);
}
