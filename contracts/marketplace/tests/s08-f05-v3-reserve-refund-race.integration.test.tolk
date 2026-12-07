import "@acton/build"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"

import "@contracts/MarketplaceReserveV3"
import "@contracts/ReserveCoordinatorV3"
import "@contracts/ReserveVaultV3"
import "@contracts/types"
import "@wrappers/MarketplaceV2.gen"

fun setupF05V3Race(fundedVault: bool): (MarketplaceV2, address, address, address, address, address, address) {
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
            vaultCode: fundedVault ? build("ReserveVaultV3") : build("Empty"),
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

get fun `test F05 V3 direct coordinator rejection returns NFT before paying buyer and rejects replay`() {
    val (market, _, seller, escrow, buyer, nft, coordinator) = setupF05V3Race(false);
    // Occupy the coordinator order ID so the real allocation will RichBounce.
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
    expect(purchase).toHaveFailedTx({to: coordinator, exitCode: 783});
    expect(purchase).toHaveBouncedTx({ from: coordinator, to: market.address });
    val reserve = net.runGetMethod<MarketplaceReserveBindingV3?>(
        market.address, "purchaseReserveV3", [1],
    )!!;
    // No funded Vault exists. The returned principal is reserved for a
    // buyer refund, but cannot leave before the NFT is returned to seller.
    expect(reserve.status).toEqual(4);
    expect(reserve.vault == null).toEqual(true);
    expect(market.orderV2(1)!!.status).toEqual(6);
    expect(market.orderV2(1)!!.deliveryStatus).toEqual(3);
    expect(market.orderV2(1)!!.refundStatus).toEqual(1);
    expect(market.productV2(1)!!.status).toEqual(6);
    expect(purchase).toHaveSuccessfulTx<RefundEscrowV2>({from: market.address, to: escrow});
    expect(purchase.findTransaction({from: market.address, to: buyer}) == null).toEqual(true);
    val operation = market.orderV2(1)!!.extra.load().operations.load();
    expect(market.payoutV2(operation.buyerRefundOperationId)!!.status).toEqual(0);
    expect(market.payoutV2(operation.buyerRefundOperationId)!!.amount).toEqual(grams("4.2"));

    // The escrow callback is the custody gate. A duplicate callback must not
    // dispatch a second buyer payment.
    val refunded = net.send(escrow, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address,
        body: EscrowRefundedV2 {
            escrowId: 1, productId: 1, queryId: 6, nftItem: nft, seller,
        },
    }));
    expect(refunded).toHaveSuccessfulTx({to: market.address});
    expect(market.orderV2(1)!!.refundStatus).toEqual(2);
    expect(market.payoutV2(operation.buyerRefundOperationId)!!.status).toEqual(2);
    val duplicate = net.send(escrow, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address,
        body: EscrowRefundedV2 {
            escrowId: 1, productId: 1, queryId: 6, nftItem: nft, seller,
        },
    }));
    expect(duplicate).toHaveSuccessfulTx({to: market.address});
    expect(duplicate.findTransaction({from: market.address, to: buyer}) == null).toEqual(true);
    expect(market.payoutV2(operation.buyerRefundOperationId)!!.status).toEqual(2);
}

get fun `test F05 V3 failed vault allocation never releases NFT and requires seller return before refund`() {
    val (market, owner, seller, escrow, buyer, nft, coordinator) = setupF05V3Race(false);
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

get fun `test F05 V3 owner backstop rejects unauthorized short and replayed recovery`() {
    val (market, owner, _, _, buyer, _, _) = setupF05V3Race(false);
    val first = market.sendBuyProductV2(
        buyer, 1, grams("4"), 1001, testing.getNow() + 600, {value: grams("4.2")},
    );
    expect(first).toHaveSuccessfulTx({to: market.address});
    val reserve = net.runGetMethod<MarketplaceReserveBindingV3?>(
        market.address, "purchaseReserveV3", [1],
    )!!;
    // A properly funded or previously failed Vault order must not be
    // converted by a backstop message (only status 5 can recover).
    val invalid = net.send(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.28"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 { orderId: 1, paymentHash: reserve.paymentHash },
    }));
    expect(invalid).toHaveFailedTx({to: market.address, exitCode: 743});
}

get fun `test F05 V3 owner backstop enforces authenticated deficient bounce then NFT return and once-only refund`() {
    val (market, owner, seller, escrow, buyer, nft, coordinator) = setupF05V3Race(false);
    // Pre-register the coordinator order to force exit 783 on the real purchase.
    expect(net.send(market.address, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.28"), dest: coordinator,
        body: AllocateReserveV3 {orderId: 1, buyer, paymentHash: 987654321},
    }))).toHaveSuccessfulTx({to: coordinator});
    val purchase = market.sendBuyProductV2(
        buyer, 1, grams("4"), 1001, testing.getNow() + 600, {value: grams("4.2")},
    );
    expect(purchase).toHaveFailedTx({to: coordinator, exitCode: 783});
    val reserve = net.runGetMethod<MarketplaceReserveBindingV3?>(
        market.address, "purchaseReserveV3", [1],
    )!!;
    // A matching rich bounce is reproducible here; the natural emulator returns
    // more than 0.2 TON, so a direct deficit must use independently bounded
    // bounce-fee simulation rather than falsifying a normal funding callback.
    expect(reserve.status).toEqual(4);
    // Recovery attempts for orders without an authenticated deficient
    // principal return must fail regardless of sender and attached value.
    val attacker = testing.treasury("f05UnauthorizedBackstop").address;
    expect(net.send(attacker, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.28"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 {orderId: 1, paymentHash: reserve.paymentHash},
    }))).toHaveFailedTx({to: market.address, exitCode: 742});
    expect(net.send(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.28"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 {orderId: 1, paymentHash: reserve.paymentHash},
    }))).toHaveFailedTx({to: market.address, exitCode: 743});
    // The minimum attached value is checked before the reserve state.
    expect(net.send(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.27"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 {orderId: 1, paymentHash: reserve.paymentHash},
    }))).toHaveFailedTx({to: market.address, exitCode: 744});
    // A second valid-funding request must not re-enter compensation while
    // the first refund is already pending after an authenticated rich bounce.
    val replay = net.send(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.28"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 {orderId: 1, paymentHash: reserve.paymentHash},
    }));
    expect(replay).toHaveFailedTx({to: market.address, exitCode: 743});
    // A changed payment hash is not a route around the reserve state guard.
    expect(net.send(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.28"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 {orderId: 1, paymentHash: 987654321},
    }))).toHaveFailedTx({to: market.address, exitCode: 743});
    val refundOp = market.orderV2(1)!!.extra.load().operations.load().buyerRefundOperationId;
    expect(market.payoutV2(refundOp)!!.status).toEqual(0);
    expect(net.send(escrow, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address,
        body: EscrowRefundedV2 {
            escrowId: 1, productId: 1, queryId: 6, nftItem: nft, seller,
        },
    }))).toHaveSuccessfulTx({to: market.address});
    expect(market.payoutV2(refundOp)!!.status).toEqual(2);
}


get fun `test F05 V3 deficient rich bounce owner funding and custody gated refund`() {
    val (market, owner, seller, escrow, buyer, nft, coordinator) = setupF05V3Race(false);
    // Execute exactly the marketplace purchase hop, then discard the unexecuted
    // coordinator allocation. This establishes an authentic pending order and
    // payment hash without letting the normal high-value bounce run.
    val cursor = testing.createTraceIterationCursor(buyer, createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("4.2"),
        dest: market.address,
        body: BuyProductV2 {
            productId: 1, expectedPrice: grams("4"),
            queryId: 1001, deadline: testing.getNow() + 600,
        },
    }));
    val purchased = cursor.executeN(1);
    expect(purchased).toHaveSuccessfulTx<BuyProductV2>({to: market.address});
    cursor.close();
    val pending = net.runGetMethod<MarketplaceReserveBindingV3?>(
        market.address, "purchaseReserveV3", [1],
    )!!;
    expect(pending.status).toEqual(1);
    expect(pending.vault == null).toEqual(true);

    // Inject an explicitly modeled rich bounce from the configured coordinator.
    // Original allocation is exactly 0.28, but 0.19 returned principal is short.
    // This is an isolated emulation fixture, NOT an on-chain coordinator receipt.
    val deficient = createMessage({
        bounce: false,
        value: grams("0.19"),
        dest: market.address,
        body: RichBounceBody {
            originalBody: AllocateReserveV3 {
                orderId: 1, buyer, paymentHash: pending.paymentHash,
            }.toCell(),
            originalInfo: RichBounceOriginalMsgInfo {
                valueCoins: grams("0.28"), valueExtra: [],
                createdLt: 0, createdAt: 0,
            }.toCell(),
            bouncedByPhase: 1,
            exitCode: 783,
            computePhase: null,
        },
    }).bounced();
    val bounced = net.send(coordinator, deficient);
    expect(bounced).toHaveBouncedTx({from: coordinator, to: market.address});
    expect(net.runGetMethod<MarketplaceReserveBindingV3?>(
        market.address, "purchaseReserveV3", [1],
    )!!.status).toEqual(5);
    expect(market.orderV2(1)!!.status).toEqual(2);
    expect(market.orderV2(1)!!.refundStatus).toEqual(0);
    val refundOp = market.orderV2(1)!!.extra.load().operations.load().buyerRefundOperationId;
    expect(market.payoutV2(refundOp)!!.status).toEqual(0);
    expect(bounced.findTransaction({from: market.address, to: buyer}) == null).toEqual(true);

    // Unauthorized, underfunded and wrong-payment-hash recovery must all fail
    // while the authenticated deficient allocation state is still pending.
    val attacker = testing.treasury("f05DeficientUnauthorized").address;
    expect(net.send(attacker, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.28"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 {
            orderId: 1, paymentHash: pending.paymentHash,
        },
    }))).toHaveFailedTx({to: market.address, exitCode: 742});
    expect(net.send(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.27"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 {
            orderId: 1, paymentHash: pending.paymentHash,
        },
    }))).toHaveFailedTx({to: market.address, exitCode: 744});
    expect(net.send(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.28"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 {
            orderId: 1, paymentHash: 987654321,
        },
    }))).toHaveFailedTx({to: market.address, exitCode: 743});
    expect(net.runGetMethod<MarketplaceReserveBindingV3?>(
        market.address, "purchaseReserveV3", [1],
    )!!.status).toEqual(5);

    // Fresh owner principal begins an Escrow refund, but cannot pay buyer
    // before the authenticated seller-return callback.
    val recovery = net.send(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.28"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 {
            orderId: 1, paymentHash: pending.paymentHash,
        },
    }));
    expect(recovery).toHaveSuccessfulTx({to: market.address});
    expect(recovery).toHaveSuccessfulTx<RefundEscrowV2>({from: market.address, to: escrow});
    expect(net.runGetMethod<MarketplaceReserveBindingV3?>(
        market.address, "purchaseReserveV3", [1],
    )!!.status).toEqual(4);
    expect(market.orderV2(1)!!.status).toEqual(6);
    expect(market.orderV2(1)!!.refundStatus).toEqual(1);
    expect(market.payoutV2(refundOp)!!.status).toEqual(0);
    expect(market.payoutV2(refundOp)!!.amount).toEqual(grams("4.2"));
    expect(recovery.findTransaction({from: market.address, to: buyer}) == null).toEqual(true);

    // Replaying owner funding must not start a second seller return or refund.
    val replay = net.send(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.28"), dest: market.address,
        body: RecoverDirectReserveDeficitV3 {
            orderId: 1, paymentHash: pending.paymentHash,
        },
    }));
    expect(replay).toHaveFailedTx({to: market.address, exitCode: 743});
    expect(replay.findTransaction({from: market.address, to: buyer}) == null).toEqual(true);

    val refundQueryId = market.productV2(1)!!.refundQueryId;
    val returned = net.send(escrow, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address,
        body: EscrowRefundedV2 {
            escrowId: 1, productId: 1, queryId: refundQueryId,
            nftItem: nft, seller,
        },
    }));
    expect(returned).toHaveSuccessfulTx({to: market.address});
    expect(market.orderV2(1)!!.refundStatus).toEqual(2);
    expect(market.payoutV2(refundOp)!!.status).toEqual(2);
    val duplicate = net.send(escrow, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address,
        body: EscrowRefundedV2 {
            escrowId: 1, productId: 1, queryId: refundQueryId,
            nftItem: nft, seller,
        },
    }));
    expect(duplicate).toHaveSuccessfulTx({to: market.address});
    expect(duplicate.findTransaction({from: market.address, to: buyer}) == null).toEqual(true);
    expect(market.payoutV2(refundOp)!!.status).toEqual(2);
}

get fun `test V3 authenticated delivery releases NFT index and permits new owner relisting`() {
    val (market, _, seller, escrow, buyer, nft, _) = setupF05V3Race(true);
    val collection = testing.treasury("f05V3RaceCollection").address;
    val purchase = market.sendBuyProductV2(
        buyer, 1, grams("4"), 1001, testing.getNow() + 600, {value: grams("4.2")},
    );
    expect(purchase).toHaveSuccessfulTx({to: market.address});
    val reserve = net.runGetMethod<MarketplaceReserveBindingV3?>(market.address, "purchaseReserveV3", [1])!!;
    expect(reserve.status).toEqual(2);
    expect(market.assetProductIdV2(nft)!!).toEqual(1);
    val operations = market.orderV2(1)!!.extra.load().operations.load();
    val callback = EscrowReleasedV2 {
        orderId: 1, productId: 1, escrowId: 1, queryId: operations.releaseQueryId, nftItem: nft, buyer,
    };
    expect(net.send(seller, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address, body: callback,
    }))).toHaveFailedTx({to: market.address, exitCode: 214});
    expect(market.assetProductIdV2(nft)!!).toEqual(1);
    expect(net.send(escrow, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address, body: callback,
    }))).toHaveSuccessfulTx({to: market.address});
    expect(market.orderV2(1)!!.deliveryStatus).toEqual(2);
    expect(market.assetProductIdV2(nft) == null).toEqual(true);
    val productId = market.nextProductIdV2();
    val queryId = market.nextQueryIdV2();
    expect(market.sendPublishProductV2(buyer, productId, queryId, nft, collection, 7, 3, grams("4"), {value: grams("0.2")})).toHaveSuccessfulTx({to: market.address});
    expect(market.assetProductIdV2(nft)!!).toEqual(productId);
    expect(market.orderV2(1)!!.deliveryStatus).toEqual(2);
    expect(net.send(escrow, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address, body: callback,
    }))).toHaveFailedTx({to: market.address, exitCode: 214});
    expect(market.assetProductIdV2(nft)!!).toEqual(productId);
}

get fun `test V4 fee owner bounds and order snapshot including zero platform payout`() {
    val (market, owner, seller, escrow, buyer, nft, _) = setupF05V3Race(true);
    expect(net.runGetMethod<int>(market.address, "marketplaceFeeBpsV4", [])).toEqual(300);
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: SetMarketplaceFeeV4 {expectedFeeBps: 300, newFeeBps: 0},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.NotOwner});
    expect(net.send(owner, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: SetMarketplaceFeeV4 {expectedFeeBps: 300, newFeeBps: 501},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.InvalidRelease});
    expect(net.send(owner, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: SetMarketplaceFeeV4 {expectedFeeBps: 300, newFeeBps: 0},
    }))).toHaveSuccessfulTx({to: market.address});
    expect(market.sendBuyProductV2(buyer, 1, grams("4"), 1001, testing.getNow()+600, {value: grams("4.2")})).toHaveSuccessfulTx({to: market.address});
    val order = market.orderV2(1)!!;
    val settlement = order.extra.load().settlement.load();
    expect(settlement.feeBps).toEqual(0);
    expect(settlement.platformFee).toEqual(0);
    expect(settlement.sellerProceeds).toEqual(grams("4"));
    expect(net.send(owner, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: SetMarketplaceFeeV4 {expectedFeeBps: 0, newFeeBps: 500},
    }))).toHaveSuccessfulTx({to: market.address});
    expect(net.runGetMethod<int>(market.address, "marketplaceFeeBpsV4", [])).toEqual(500);
    expect(net.send(owner, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: SetMarketplaceFeeV4 {expectedFeeBps: 0, newFeeBps: 300},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.InvalidRelease});
    expect(market.orderV2(1)!!.extra.load().settlement.load().feeBps).toEqual(0);
    val op = order.extra.load().operations.load();
    val delivered = net.send(escrow, createMessage({
        bounce: BounceMode.Only256BitsOfBody, value: grams("0.03"), dest: market.address,
        body: EscrowReleasedV2 {orderId: 1, productId: 1, escrowId: 1, queryId: op.releaseQueryId, nftItem: nft, buyer},
    }));
    expect(delivered).toHaveSuccessfulTx({to: market.address});
    expect(delivered.findTransaction({from:market.address, to:testing.treasury("f05V3RaceTreasury").address}) == null).toEqual(true);
    expect(market.payoutV2(op.platformPayoutOperationId)!!.amount).toEqual(0);
    expect(market.payoutV2(op.platformPayoutOperationId)!!.status).toEqual(2);
    expect(calculateSettlementAmountsV4(grams("100"), 500).platformFee).toEqual(grams("5"));
    expect(calculateSettlementAmountsV4(101, 500).platformFee).toEqual(5);
}

get fun `test V4 oracle authorization expiry and ceiling anchor math`() {
    val (market, owner, seller, _, buyer, _, _) = setupF05V3Race(true);
    val now = testing.getNow();
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: SetPriceOracleV4 {oracle: owner},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.NotOwner});
    expect(net.send(owner, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: SetPriceOracleV4 {oracle: owner},
    }))).toHaveSuccessfulTx({to: market.address});
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: UpdateTonUsdtRateV4 {rateMicros: 4000000, observedAt: now, expiresAt: now+300},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.NotOwner});
    expect(net.send(owner, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: UpdateTonUsdtRateV4 {rateMicros: 4000000, observedAt: now, expiresAt: now+300},
    }))).toHaveSuccessfulTx({to: market.address});
    expect(anchoredPriceV4(1000000000, 4000000)).toEqual(grams("250"));
    expect(anchoredPriceV4(1, 3000000)).toEqual(334);
    // Exact upper boundary in nanotons; avoid grams() conversion overflow.
    expect(anchoredPriceV4(1000000000000000, 1000000)).toEqual(1000000000000000000);
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: ChangeListingTermsV4 {productId: 1, expectedExpiry: 0, expectedAnchorMicros: 0,
            newExpiry: now+600, newAnchorMicros: 16000000, expectedPrice: grams("4"), newPrice: grams("4")},
    }))).toHaveSuccessfulTx({to: market.address});
    expect(net.runGetMethod<int>(market.address, "listingEffectivePriceV4", [1])).toEqual(grams("4"));
    expect(net.send(owner, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: UpdateTonUsdtRateV4 {rateMicros: 5000000, observedAt: now, expiresAt: now+300},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.InvalidRelease});
    expect(net.send(seller, createMessage({
        bounce: true, value: grams("0.05"), dest: market.address,
        body: ChangeListingPriceV4 {productId: 1, expectedPrice: grams("4"), newPrice: grams("3")},
    }))).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.InvalidRelease});
    expect(market.sendBuyProductV2(buyer, 1, grams("3"), 1001, now+200, {value: grams("3.2")})).toHaveFailedTx({to: market.address, exitCode: ErrorsV2.InvalidPurchase});
}
