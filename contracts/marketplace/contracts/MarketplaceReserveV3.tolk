import "ReserveCoordinatorV3"
import "ReserveVaultV3"
import "types"

struct MarketplaceReserveBindingV3 {
    paymentHash: uint256
    vault: address?
    status: uint8
}

struct (0x72730701) SetReserveCoordinatorV3 {
    coordinator: address
}

struct (0x72730702) RecoverDirectReserveDeficitV3 {
    orderId: uint64
    paymentHash: uint256
}

struct MarketplaceReservePurchaseStorageV3 {
    coordinator: address
    coordinatorConfigured: bool
    reserves: map<uint64, Cell<MarketplaceReserveBindingV3>>
    schemaVersion: uint16
    treasury: address
    treasuryConfigured: bool
    nextOrderId: uint64
    nextOperationId: uint64
    // Listing refund query correlation lives here to keep the root to four refs.
    refundQueryToProduct: map<uint64, uint64>
    orders: Cell<MarketplaceV2OrderStorage>
    payoutStorage: Cell<MarketplaceV2PayoutStorage>
}

struct MarketplaceReserveStorageV3 {
    owner: address
    escrow: address
    escrowConfigured: bool
    nextProductId: uint64
    nextQueryId: uint64
    products: map<uint64, Cell<MarketplaceV2Product>>
    // NFT Item address -> pending/active Marketplace V2 product ID.
    assetListings: map<address, uint64>
    queryToProduct: map<uint64, uint64>
    purchaseStorage: Cell<MarketplaceReservePurchaseStorageV3>
    // V4 replacement StateInit only; not compatible with existing V3 data.
    feeBpsV4: uint16 = 300
}

fun MarketplaceReserveStorageV3.load(): MarketplaceReserveStorageV3 {
    return MarketplaceReserveStorageV3.fromCell(contract.getData());
}

fun MarketplaceReserveStorageV3.save(self) {
    contract.setData(self.toCell());
}

contract MarketplaceReserveV3 {
    author: "TON Market"
    version: "3.0.0"
    description: "Production V3 reserve-gated marketplace integrated with NFT Escrow V2"
    storage: MarketplaceReserveStorageV3
    incomingMessages: MarketplaceReserveMessageV3
}

type MarketplaceReserveMessageV3 =
    | SetReserveCoordinatorV3
    | ReserveAllocationFailedV3
    | RecoverDirectReserveDeficitV3
    | ReserveAllocationConfirmedV3
    | SetMarketplaceV2Escrow
    | SetMarketplaceV2Treasury
    | BuyProductV2
    | RetryPayoutV2
    | EscrowReleasedV2
    | EscrowReleaseFailedV2
    | PublishProductV2
    | PublishProductV4
    | SetPriceOracleV4
    | UpdateTonUsdtRateV4
    | ChangeListingTermsV4
    | CancelProductV2
    | ChangeListingPriceV4
    | SetMarketplaceFeeV4
    | CancelPendingListingV4
    | PendingEscrowCancelledV4
    | EscrowDepositedV2
    | EscrowRefundedV2

fun onInternalMessage(in: InMessage) {
    val msg = lazy MarketplaceReserveMessageV3.fromSlice(in.body);

    match (msg) {
        SetReserveCoordinatorV3 => {
            var storage = MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            assert (in.senderAddress == storage.owner) throw ErrorsV2.NotOwner;
            assert (!purchase.coordinatorConfigured && purchase.nextOrderId == 1) throw 741;
            assert (
                msg.coordinator != contract.getAddress() && msg.coordinator != storage.escrow &&
                msg.coordinator != storage.owner
            ) throw 741;
            purchase.coordinator = msg.coordinator;
            purchase.coordinatorConfigured = true;
            storage.purchaseStorage = purchase.toCell();
            storage.save();
        }
        ReserveAllocationFailedV3 => {
            var storage = MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            assert (
                purchase.coordinatorConfigured && in.senderAddress == purchase.coordinator
            ) throw 742;
            assert (in.valueCoins == grams("0.2")) throw 744;
            val found = purchase.reserves.get(msg.orderId);
            assert (found.isFound) throw 743;
            var binding = MarketplaceReserveBindingV3.fromCell(found.loadValue());
            assert (binding.status == 1 && binding.vault == null) throw 743;
            assert (binding.paymentHash == msg.paymentHash) throw 743;
            var orders = purchase.orders.load();
            var payouts = purchase.payoutStorage.load();
            val orderFound = orders.orders.get(msg.orderId);
            assert (orderFound.isFound) throw 743;
            var order = MarketplaceV2Order.fromCell(orderFound.loadValue());
            val extra = order.extra.load();
            val asset = extra.asset.load();
            val parties = extra.parties.load();
            val settlement = extra.settlement.load();
            val operations = extra.operations.load();
            assert (
                order.status == 2 && order.deliveryStatus == 1 && order.refundStatus == 0
            ) throw 743;
            var product = MarketplaceV2Product.fromCell(
                storage.products.get(order.productId).loadValue(),
            );
            assert (product.status == 3 && product.escrowId == asset.escrowId) throw 743;
            val queryId = storage.nextQueryId;
            assert (queryId > 0 && !orders.refundQueryToOrder.get(queryId).isFound) throw 743;
            var refund = MarketplaceV2Payout.fromCell(
                payouts.payouts.get(operations.buyerRefundOperationId).loadValue(),
            );
            assert (
                refund.status == 0 && refund.kind == 3 && refund.beneficiary == parties.buyer
            ) throw 743;
            // Experimental failure subsidy: full gross+reserve, no fee deduction.
            refund.amount = settlement.gross + settlement.processingReserve;
            payouts.payouts.set(refund.operationId, refund.toCell());
            order.status = 6;
            order.deliveryStatus = 3;
            order.refundStatus = 1;
            orders.orders.set(order.id, order.toCell());
            orders.refundQueryToOrder.set(queryId, order.id);
            purchase.refundQueryToProduct.set(queryId, order.productId);
            product.status = 6;
            product.refundQueryId = queryId;
            storage.products.set(product.id, product.toCell());
            binding.status = 3;
            binding.vault = msg.vault;
            purchase.reserves.set(order.id, binding.toCell());
            purchase.orders = orders.toCell();
            purchase.payoutStorage = payouts.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.nextQueryId = queryId + 1;
            storage.save();
            // Existing EscrowRefunded handler will pay only after NFT return.
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.05"),
                dest: storage.escrow,
                body: RefundEscrowV2 {
                    escrowId: asset.escrowId,
                    productId: order.productId,
                    queryId,
                    seller: parties.seller,
                },
            }).send(SEND_MODE_PAY_FEES_SEPARATELY);
        }
        RecoverDirectReserveDeficitV3 => {
            var storage = MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            assert (
                purchase.coordinatorConfigured && in.senderAddress == storage.owner
            ) throw 742;
            // Require fresh full principal plus operating allowance; never rely on other orders.
            assert (in.valueCoins >= grams("0.28")) throw 744;
            val found = purchase.reserves.get(msg.orderId);
            assert (found.isFound) throw 743;
            var binding = MarketplaceReserveBindingV3.fromCell(found.loadValue());
            assert (binding.status == 5 && binding.vault == null) throw 743;
            assert (binding.paymentHash == msg.paymentHash) throw 743;
            var orders = purchase.orders.load();
            var payouts = purchase.payoutStorage.load();
            val orderFound = orders.orders.get(msg.orderId);
            assert (orderFound.isFound) throw 743;
            var order = MarketplaceV2Order.fromCell(orderFound.loadValue());
            val extra = order.extra.load();
            val asset = extra.asset.load();
            val parties = extra.parties.load();
            val settlement = extra.settlement.load();
            val operations = extra.operations.load();
            assert (
                order.status == 2 && order.deliveryStatus == 1 && order.refundStatus == 0
            ) throw 743;
            var product = MarketplaceV2Product.fromCell(
                storage.products.get(order.productId).loadValue(),
            );
            assert (product.status == 3 && product.escrowId == asset.escrowId) throw 743;
            val queryId = storage.nextQueryId;
            assert (queryId > 0 && !orders.refundQueryToOrder.get(queryId).isFound && !orders.paymentQueryToOrder.get(queryId).isFound) throw 743;
            var refund = MarketplaceV2Payout.fromCell(
                payouts.payouts.get(operations.buyerRefundOperationId).loadValue(),
            );
            assert (
                refund.status == 0 && refund.kind == 3 && refund.beneficiary == parties.buyer
            ) throw 743;
            // Owner-funded recovery of an authenticated deficient direct bounce.
            refund.amount = settlement.gross + settlement.processingReserve;
            payouts.payouts.set(refund.operationId, refund.toCell());
            order.status = 6;
            order.deliveryStatus = 3;
            order.refundStatus = 1;
            orders.orders.set(order.id, order.toCell());
            orders.refundQueryToOrder.set(queryId, order.id);
            purchase.refundQueryToProduct.set(queryId, order.productId);
            product.status = 6;
            product.refundQueryId = queryId;
            storage.products.set(product.id, product.toCell());
            binding.status = 4;
            purchase.reserves.set(order.id, binding.toCell());
            purchase.orders = orders.toCell();
            purchase.payoutStorage = payouts.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.nextQueryId = queryId + 1;
            storage.save();
            // Existing EscrowRefunded handler will pay only after NFT return.
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.05"),
                dest: storage.escrow,
                body: RefundEscrowV2 {
                    escrowId: asset.escrowId,
                    productId: order.productId,
                    queryId,
                    seller: parties.seller,
                },
            }).send(SEND_MODE_PAY_FEES_SEPARATELY);
        }
        ReserveAllocationConfirmedV3 => {
            var storage = MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            assert (
                purchase.coordinatorConfigured && in.senderAddress == purchase.coordinator
            ) throw 742;
            val found = purchase.reserves.get(msg.orderId);
            assert (found.isFound) throw 743;
            var binding = MarketplaceReserveBindingV3.fromCell(found.loadValue());
            assert (binding.paymentHash == msg.paymentHash) throw 743;
            if (binding.status == 2) {
                assert (binding.vault != null) throw 743;
                assert (binding.vault!! == msg.vault) throw 743;
                return;
            }
            assert (binding.status == 1 && binding.vault == null) throw 743;
            val orders = purchase.orders.load();
            val order = MarketplaceV2Order.fromCell(orders.orders.get(msg.orderId).loadValue());
            val extra = order.extra.load();
            val parties = extra.parties.load();
            val asset = extra.asset.load();
            val operations = extra.operations.load();
            assert (order.status == 2 && order.deliveryStatus == 1) throw 743;
            binding.status = 2;
            binding.vault = msg.vault;
            purchase.reserves.set(msg.orderId, binding.toCell());
            storage.purchaseStorage = purchase.toCell();
            storage.save();
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.05"),
                dest: storage.escrow,
                body: ReleaseEscrowV2 {
                    orderId: order.id,
                    productId: order.productId,
                    escrowId: asset.escrowId,
                    queryId: operations.releaseQueryId,
                    buyer: parties.buyer,
                },
            }).send(SEND_MODE_REGULAR);
        }

        SetMarketplaceV2Escrow => {
            // Materialize the complete storage value before mutating the escrow
            // address. This avoids retaining a lazy storage view across the
            // address/configuration writes in production deployment.
            var storage = MarketplaceReserveStorageV3.load();
            assert (in.senderAddress == storage.owner) throw ErrorsV2.NotOwner;
            // Bind the V2 Escrow once. Rotating it after listings exist would strand
            // callbacks and split custody authority across two contract addresses.
            assert (!storage.escrowConfigured) throw ErrorsV2.InvalidRelease;
            // Reject self/owner as escrow: either would permanently brick custody callbacks.
            assert (msg.escrow != contract.getAddress()) throw ErrorsV2.InvalidRelease;
            assert (msg.escrow != storage.owner) throw ErrorsV2.InvalidRelease;
            storage.escrow = msg.escrow;
            storage.escrowConfigured = true;
            storage.save();
        }

        SetMarketplaceV2Treasury => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            assert (in.senderAddress == storage.owner) throw ErrorsV2.NotOwner;
            var purchase = storage.purchaseStorage.load();
            assert (purchase.schemaVersion == 3) throw ErrorsV2.InvalidRelease;
            // Treasury is immutable after configuration. Changing it after an order
            // exists would redirect already-created platform liabilities.
            assert (!purchase.treasuryConfigured) throw ErrorsV2.InvalidRelease;
            assert (purchase.nextOrderId == 1) throw ErrorsV2.InvalidRelease;
            val orderStorage = purchase.orders.load();
            assert (!orderStorage.orders.get(1).isFound) throw ErrorsV2.InvalidRelease;
            assert (msg.treasury != contract.getAddress()) throw ErrorsV2.InvalidRelease;
            assert (msg.treasury != storage.escrow) throw ErrorsV2.InvalidRelease;
            purchase.treasury = msg.treasury;
            purchase.treasuryConfigured = true;
            storage.purchaseStorage = purchase.toCell();
            storage.save();
        }

        SetMarketplaceFeeV4 => {
            var storage = MarketplaceReserveStorageV3.load();
            assert (in.senderAddress == storage.owner) throw ErrorsV2.NotOwner;
            assert (in.valueCoins >= grams("0.02")) throw ErrorsV2.InvalidRelease;
            assert (msg.newFeeBps <= 500 && msg.expectedFeeBps == storage.feeBpsV4) throw ErrorsV2.InvalidRelease;
            storage.feeBpsV4 = msg.newFeeBps;
            storage.save();
        }

        SetPriceOracleV4 => {
            var storage = MarketplaceReserveStorageV3.load();
            assert (in.senderAddress == storage.owner && in.valueCoins >= grams("0.02")) throw ErrorsV2.NotOwner;
            assert (msg.oracle != contract.getAddress() && msg.oracle != storage.escrow) throw ErrorsV2.InvalidRelease;
            var purchase = storage.purchaseStorage.load();
            var payouts = purchase.payoutStorage.load();
            payouts.priceOracleV4 = msg.oracle;
            // Rotating the publisher invalidates the previous quote.
            payouts.tonRateMicrosV4 = 0;
            payouts.rateObservedAtV4 = 0;
            payouts.rateExpiresAtV4 = 0;
            purchase.payoutStorage = payouts.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.save();
        }

        UpdateTonUsdtRateV4 => {
            var storage = MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            var payouts = purchase.payoutStorage.load();
            assert (payouts.priceOracleV4 != null && in.senderAddress == payouts.priceOracleV4!!) throw ErrorsV2.NotOwner;
            val now = blockchain.now();
            assert (in.valueCoins >= grams("0.02") &&
                msg.rateMicros > 0 && msg.rateMicros <= 1000000000 &&
                msg.observedAt > payouts.rateObservedAtV4 && msg.observedAt <= now &&
                msg.observedAt + 120 >= now && msg.expiresAt > now &&
                msg.expiresAt <= msg.observedAt + 300) throw ErrorsV2.InvalidRelease;
            payouts.tonRateMicrosV4 = msg.rateMicros;
            payouts.rateObservedAtV4 = msg.observedAt;
            payouts.rateExpiresAtV4 = msg.expiresAt;
            purchase.payoutStorage = payouts.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.save();
        }

        BuyProductV2 => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            assert (purchase.schemaVersion == 3) throw ErrorsV2.InvalidPurchase;
            assert (purchase.treasuryConfigured) throw ErrorsV2.InvalidPurchase;
            assert (storage.escrowConfigured) throw ErrorsV2.InvalidPurchase;
            assert (msg.queryId > 0) throw ErrorsV2.InvalidPurchase;
            assert (msg.deadline >= blockchain.now() && msg.deadline >= in.createdAt) throw ErrorsV2.InvalidPurchase;
            assert (msg.deadline <= in.createdAt + 900) throw ErrorsV2.InvalidPurchase;

            val productResult = storage.products.get(msg.productId);
            assert (productResult.isFound) throw ErrorsV2.InvalidPurchase;
            var product = MarketplaceV2Product.fromCell(productResult.loadValue());
            assert (product.id == msg.productId) throw ErrorsV2.InvalidPurchase;
            assert (product.status == 2 && product.escrowId > 0) throw ErrorsV2.InvalidPurchase;
            assert (in.senderAddress != product.seller) throw ErrorsV2.InvalidPurchase;
            assert (in.senderAddress != storage.escrow) throw ErrorsV2.InvalidPurchase;
            assert (in.senderAddress != contract.getAddress()) throw ErrorsV2.InvalidPurchase;
            assert (in.senderAddress != product.nftItem) throw ErrorsV2.InvalidPurchase;
            val termsStorage = purchase.payoutStorage.load();
            val termsEntry = termsStorage.listingTermsV4.get(product.id);
            if (termsEntry.isFound) {
                val terms = ListingTermsV4.fromCell(termsEntry.loadValue());
                assert (terms.expiresAt == 0 || blockchain.now() < terms.expiresAt) throw ErrorsV2.InvalidPurchase;
                if (terms.anchorMicros > 0) {
                    assert (termsStorage.rateExpiresAtV4 > blockchain.now()) throw ErrorsV2.InvalidPurchase;
                    product.price = anchoredPriceV4(terms.anchorMicros, termsStorage.tonRateMicrosV4);
                }
            }
            assert (msg.expectedPrice == product.price) throw ErrorsV2.InvalidPurchase;

            // The 0.2 TON buyer reserve is isolated through the coordinator.
            // This experiment subsidizes 0.08 TON allocation overhead and other
            // processing expenses from prefunded platform operational balances.
            // Any under/over-payment bounces as a whole; no partial order is created.
            assert (in.valueCoins == product.price + grams("0.2")) throw ErrorsV2.InvalidPayment;

            assert (purchase.coordinatorConfigured) throw 741;
            var orderStorage = purchase.orders.load();
            var payoutStorage = purchase.payoutStorage.load();
            assert (
                !orderStorage.productToOrder.get(msg.productId).isFound
            ) throw ErrorsV2.InvalidPurchase;
            assert (
                !orderStorage.paymentQueryToOrder.get(msg.queryId).isFound
            ) throw ErrorsV2.InvalidPurchase;
            assert (
                !payoutStorage.payoutQueryToOperation.get(msg.queryId).isFound
            ) throw ErrorsV2.InvalidPurchase;

            val orderId = purchase.nextOrderId;
            val releaseQueryId = storage.nextQueryId;
            val sellerPayoutQueryId = releaseQueryId + 1;
            val platformPayoutQueryId = releaseQueryId + 2;
            val buyerRefundQueryId = releaseQueryId + 3;
            val sellerPayoutOperationId = purchase.nextOperationId;
            val platformPayoutOperationId = sellerPayoutOperationId + 1;
            val buyerRefundOperationId = platformPayoutOperationId + 1;
            assert (orderId > 0 && releaseQueryId > 0) throw ErrorsV2.InvalidPurchase;
            assert (sellerPayoutOperationId > 0) throw ErrorsV2.InvalidPurchase;
            assert (msg.queryId != releaseQueryId) throw ErrorsV2.InvalidPurchase;
            assert (msg.queryId != sellerPayoutQueryId) throw ErrorsV2.InvalidPurchase;
            assert (msg.queryId != platformPayoutQueryId) throw ErrorsV2.InvalidPurchase;
            assert (msg.queryId != buyerRefundQueryId) throw ErrorsV2.InvalidPurchase;
            assert (msg.queryId > buyerRefundQueryId) throw ErrorsV2.InvalidPurchase;
            assert (
                !orderStorage.paymentQueryToOrder.get(releaseQueryId).isFound
            ) throw ErrorsV2.InvalidPurchase;
            assert (
                !orderStorage.paymentQueryToOrder.get(sellerPayoutQueryId).isFound
            ) throw ErrorsV2.InvalidPurchase;
            assert (
                !orderStorage.paymentQueryToOrder.get(platformPayoutQueryId).isFound
            ) throw ErrorsV2.InvalidPurchase;
            assert (
                !orderStorage.paymentQueryToOrder.get(buyerRefundQueryId).isFound
            ) throw ErrorsV2.InvalidPurchase;

            val feeBps = storage.feeBpsV4;
            assert (feeBps <= 500) throw ErrorsV2.InvalidPurchase;
            val amounts = calculateSettlementAmountsV4(product.price, feeBps);
            val productExtra = product.extra.load();
            val operations = MarketplaceV2OrderOperations {
                paymentQueryId: msg.queryId,
                releaseQueryId,
                sellerPayoutOperationId,
                platformPayoutOperationId,
                buyerRefundOperationId,
                sellerPayoutQueryId,
                platformPayoutQueryId,
                buyerRefundQueryId,
            };
            val orderExtra = MarketplaceV2OrderExtra {
                parties: MarketplaceV2OrderParties {
                    buyer: in.senderAddress,
                    seller: product.seller,
                    treasury: purchase.treasury,
                }.toCell(),
                asset: MarketplaceV2OrderAsset {
                    nftItem: product.nftItem,
                    collection: productExtra.collection,
                    itemIndex: productExtra.itemIndex,
                    escrowId: product.escrowId,
                }.toCell(),
                settlement: MarketplaceV2OrderSettlement {
                    gross: amounts.gross,
                    feeBps,
                    feeRoundingVersion: 1,
                    platformFee: amounts.platformFee,
                    sellerProceeds: amounts.sellerAmount,
                    processingReserve: grams("0.2"),
                }.toCell(),
                operations: operations.toCell(),
            };
            val order = MarketplaceV2Order {
                id: orderId,
                productId: product.id,
                status: 2,
                deliveryStatus: 1,
                sellerPayoutStatus: 1,
                platformPayoutStatus: 1,
                refundStatus: 0,
                createdAt: in.createdAt,
                extra: orderExtra.toCell(),
            };
            val sellerPayout = MarketplaceV2Payout {
                orderId,
                operationId: sellerPayoutOperationId,
                queryId: sellerPayoutQueryId,
                beneficiary: product.seller,
                amount: amounts.sellerAmount,
                kind: 1,
                status: 1,
                createdAt: in.createdAt,
            };
            val platformPayout = MarketplaceV2Payout {
                orderId,
                operationId: platformPayoutOperationId,
                queryId: platformPayoutQueryId,
                beneficiary: purchase.treasury,
                amount: amounts.platformFee,
                kind: 2,
                status: 1,
                createdAt: in.createdAt,
            };
            val buyerRefund = MarketplaceV2Payout {
                orderId,
                operationId: buyerRefundOperationId,
                queryId: buyerRefundQueryId,
                beneficiary: in.senderAddress,
                amount: amounts.gross,
                kind: 3,
                status: 0,
                createdAt: in.createdAt,
            };

            orderStorage.orders.set(orderId, order.toCell());
            orderStorage.productToOrder.set(msg.productId, orderId);
            orderStorage.paymentQueryToOrder.set(msg.queryId, orderId);
            payoutStorage.payouts.set(sellerPayoutOperationId, sellerPayout.toCell());
            payoutStorage.payouts.set(platformPayoutOperationId, platformPayout.toCell());
            payoutStorage.payouts.set(buyerRefundOperationId, buyerRefund.toCell());
            payoutStorage.payoutQueryToOperation.set(sellerPayoutQueryId, sellerPayoutOperationId);
            payoutStorage
                .payoutQueryToOperation
                .set(platformPayoutQueryId, platformPayoutOperationId);
            purchase.orders = orderStorage.toCell();
            purchase.payoutStorage = payoutStorage.toCell();
            purchase
                .reserves
                .set(
                    orderId,
                    MarketplaceReserveBindingV3 {
                        paymentHash: in.body.hash(),
                        vault: null,
                        status: 1,
                    }.toCell(),
                );
            purchase.nextOrderId = orderId + 1;
            purchase.nextOperationId = buyerRefundOperationId + 1;
            storage.purchaseStorage = purchase.toCell();
            storage.nextQueryId = buyerRefundQueryId + 1;

            // Reserve the product and persist every liability before calling Escrow.
            product.status = 3;
            storage.products.set(msg.productId, product.toCell());
            storage.save();

            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.28"),
                dest: purchase.coordinator,
                body: AllocateReserveV3 {
                    orderId,
                    buyer: in.senderAddress,
                    paymentHash: in.body.hash(),
                },
            }).send(SEND_MODE_PAY_FEES_SEPARATELY);
        }

        EscrowReleaseFailedV2 => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            // Only an order whose reserve funding was acknowledged can
            // have a legitimate NFT release failure to compensate.
            val reserveResult = purchase.reserves.get(msg.orderId);
            assert (reserveResult.isFound) throw 743;
            val reserve = MarketplaceReserveBindingV3.fromCell(reserveResult.loadValue());
            assert (reserve.status == 2 && reserve.vault != null) throw 743;
            var orderStorage = purchase.orders.load();
            assert (storage.escrowConfigured) throw ErrorsV2.InvalidDelivery;
            assert (in.senderAddress == storage.escrow) throw ErrorsV2.InvalidDelivery;

            val orderResult = orderStorage.orders.get(msg.orderId);
            assert (orderResult.isFound) throw ErrorsV2.InvalidDelivery;
            var order = MarketplaceV2Order.fromCell(orderResult.loadValue());
            val extra = order.extra.load();
            val parties = extra.parties.load();
            val asset = extra.asset.load();
            val operations = extra.operations.load();
            assert (order.status == 2 && order.deliveryStatus == 1) throw ErrorsV2.InvalidDelivery;
            assert (order.productId == msg.productId) throw ErrorsV2.InvalidDelivery;
            assert (asset.escrowId == msg.escrowId) throw ErrorsV2.InvalidDelivery;
            assert (asset.nftItem == msg.nftItem) throw ErrorsV2.InvalidDelivery;
            assert (parties.buyer == msg.buyer) throw ErrorsV2.InvalidDelivery;
            assert (operations.releaseQueryId == msg.queryId) throw ErrorsV2.InvalidDelivery;

            val returnQueryId = storage.nextQueryId;
            assert (returnQueryId > 0) throw ErrorsV2.InvalidRefund;
            assert (
                !orderStorage.paymentQueryToOrder.get(returnQueryId).isFound
            ) throw ErrorsV2.InvalidRefund;
            assert (
                !orderStorage.refundQueryToOrder.get(returnQueryId).isFound
            ) throw ErrorsV2.InvalidRefund;
            order.status = 6;
            order.deliveryStatus = 3;
            order.refundStatus = 1;
            orderStorage.orders.set(order.id, order.toCell());
            orderStorage.refundQueryToOrder.set(returnQueryId, order.id);
            purchase.refundQueryToProduct.set(returnQueryId, order.productId);
            purchase.orders = orderStorage.toCell();

            val productResult = storage.products.get(order.productId);
            assert (productResult.isFound) throw ErrorsV2.InvalidRefund;
            var product = MarketplaceV2Product.fromCell(productResult.loadValue());
            assert (
                product.status == 3 && product.nftItem == msg.nftItem
            ) throw ErrorsV2.InvalidRefund;
            product.status = 6;
            product.refundQueryId = returnQueryId;
            storage.products.set(product.id, product.toCell());
            storage.purchaseStorage = purchase.toCell();
            storage.nextQueryId = returnQueryId + 1;
            storage.save();

            val returnNft = createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.05"),
                dest: storage.escrow,
                body: RefundEscrowV2 {
                    escrowId: msg.escrowId,
                    productId: msg.productId,
                    queryId: returnQueryId,
                    seller: parties.seller,
                },
            });
            returnNft.send(SEND_MODE_REGULAR);

            val ack = createMessage({
                bounce: BounceMode.Only256BitsOfBody,
                value: grams("0.03"),
                dest: storage.escrow,
                body: EscrowReleaseFailureAckV2 {
                    orderId: msg.orderId,
                    productId: msg.productId,
                    escrowId: msg.escrowId,
                    queryId: msg.queryId,
                    nftItem: msg.nftItem,
                    buyer: msg.buyer,
                },
            });
            ack.send(SEND_MODE_REGULAR);
        }

        EscrowReleasedV2 => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            // A delivery callback must never settle an order whose reserve
            // allocation has not been acknowledged by the coordinator.
            val reserveResult = purchase.reserves.get(msg.orderId);
            assert (reserveResult.isFound) throw 743;
            val reserve = MarketplaceReserveBindingV3.fromCell(reserveResult.loadValue());
            assert (reserve.status == 2 && reserve.vault != null) throw 743;
            var orderStorage = purchase.orders.load();
            var payoutStorage = purchase.payoutStorage.load();
            assert (storage.escrowConfigured) throw ErrorsV2.InvalidDelivery;
            assert (in.senderAddress == storage.escrow) throw ErrorsV2.InvalidDelivery;

            val orderResult = orderStorage.orders.get(msg.orderId);
            assert (orderResult.isFound) throw ErrorsV2.InvalidDelivery;
            var order = MarketplaceV2Order.fromCell(orderResult.loadValue());
            val extra = order.extra.load();
            val parties = extra.parties.load();
            val asset = extra.asset.load();
            val operations = extra.operations.load();
            assert (order.status == 2 && order.deliveryStatus == 1) throw ErrorsV2.InvalidDelivery;
            assert (order.productId == msg.productId) throw ErrorsV2.InvalidDelivery;
            assert (asset.escrowId == msg.escrowId) throw ErrorsV2.InvalidDelivery;
            assert (asset.nftItem == msg.nftItem) throw ErrorsV2.InvalidDelivery;
            assert (parties.buyer == msg.buyer) throw ErrorsV2.InvalidDelivery;
            assert (operations.releaseQueryId == msg.queryId) throw ErrorsV2.InvalidDelivery;

            val sellerPayoutResult = payoutStorage.payouts.get(operations.sellerPayoutOperationId);
            val platformPayoutResult = payoutStorage
                .payouts
                .get(operations.platformPayoutOperationId);
            assert (
                sellerPayoutResult.isFound && platformPayoutResult.isFound
            ) throw ErrorsV2.InvalidPayout;
            var sellerPayout = MarketplaceV2Payout.fromCell(sellerPayoutResult.loadValue());
            var platformPayout = MarketplaceV2Payout.fromCell(platformPayoutResult.loadValue());
            assert (
                sellerPayout.status == 1 && platformPayout.status == 1
            ) throw ErrorsV2.InvalidPayout;
            assert (
                sellerPayout.orderId == order.id && platformPayout.orderId == order.id
            ) throw ErrorsV2.InvalidPayout;

            sellerPayout.status = 2;
            platformPayout.status = 2;
            order.status = 5;
            order.deliveryStatus = 2;
            order.sellerPayoutStatus = 2;
            order.platformPayoutStatus = 2;
            // The authenticated escrow callback proves delivery to this order's buyer.
            // Release only this product's active NFT index; retain the historical
            // product and order records and never clear a later listing's binding.
            val listingResult = storage.assetListings.get(asset.nftItem);
            if (listingResult.isFound && listingResult.loadValue() == order.productId) {
                storage.assetListings.delete(asset.nftItem);
            }
            payoutStorage.payouts.set(sellerPayout.operationId, sellerPayout.toCell());
            payoutStorage.payouts.set(platformPayout.operationId, platformPayout.toCell());
            orderStorage.orders.set(order.id, order.toCell());
            purchase.orders = orderStorage.toCell();
            purchase.payoutStorage = payoutStorage.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.save();

            val sellerTransfer = createMessage({
                bounce: BounceMode.RichBounce,
                value: sellerPayout.amount,
                dest: sellerPayout.beneficiary,
                body: SellerPayoutV2 {
                    orderId: order.id,
                    operationId: sellerPayout.operationId,
                    queryId: sellerPayout.queryId,
                },
            });
            sellerTransfer.send(SEND_MODE_PAY_FEES_SEPARATELY);

            // A zero-valued liability is satisfied without creating a transfer.
            if (platformPayout.amount > 0) {
                val platformTransfer = createMessage({
                    bounce: BounceMode.RichBounce,
                    value: platformPayout.amount,
                    dest: platformPayout.beneficiary,
                    body: PlatformPayoutV2 {
                        orderId: order.id,
                        operationId: platformPayout.operationId,
                        queryId: platformPayout.queryId,
                    },
                });
                platformTransfer.send(SEND_MODE_PAY_FEES_SEPARATELY);
            }

            // The per-order reserve is released only after the Escrow confirms
            // NFT delivery and the marketplace has committed both payout liabilities.
            assert (reserve.vault != null) throw 743;
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.03"),
                dest: reserve.vault!!,
                body: DispatchReserveRefundV3 { orderId: order.id },
            }).send(SEND_MODE_PAY_FEES_SEPARATELY);

            val ack = createMessage({
                bounce: BounceMode.Only256BitsOfBody,
                value: grams("0.03"),
                dest: storage.escrow,
                body: EscrowReleaseAckV2 {
                    orderId: msg.orderId,
                    productId: msg.productId,
                    escrowId: msg.escrowId,
                    queryId: msg.queryId,
                    nftItem: msg.nftItem,
                    buyer: msg.buyer,
                },
            });
            ack.send(SEND_MODE_REGULAR);
        }

        RetryPayoutV2 => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            var orderStorage = purchase.orders.load();
            var payoutStorage = purchase.payoutStorage.load();
            val payoutResult = payoutStorage.payouts.get(msg.operationId);
            assert (payoutResult.isFound) throw ErrorsV2.InvalidPayout;
            var payout = MarketplaceV2Payout.fromCell(payoutResult.loadValue());
            assert (payout.status == 3) throw ErrorsV2.InvalidPayout;
            assert (payout.operationId == msg.operationId) throw ErrorsV2.InvalidPayout;
            val orderResult = orderStorage.orders.get(payout.orderId);
            assert (orderResult.isFound) throw ErrorsV2.InvalidPayout;
            var order = MarketplaceV2Order.fromCell(orderResult.loadValue());
            if (payout.kind == 3) {
                // A bounced refund is not independent proof that its principal
                // returned. Never dispatch a second buyer refund from this
                // permissionless retry path.
                throw ErrorsV2.InvalidPayout;
            } else {
                assert (order.deliveryStatus == 2) throw ErrorsV2.InvalidPayout;
                assert (payout.kind == 1 || payout.kind == 2) throw ErrorsV2.InvalidPayout;
            }

            val newQueryId = storage.nextQueryId;
            assert (newQueryId > 0) throw ErrorsV2.InvalidPayout;
            assert (
                !orderStorage.paymentQueryToOrder.get(newQueryId).isFound
            ) throw ErrorsV2.InvalidPayout;
            assert (
                !payoutStorage.payoutQueryToOperation.get(newQueryId).isFound
            ) throw ErrorsV2.InvalidPayout;
            payout.queryId = newQueryId;
            payout.status = 2;
            payoutStorage.payouts.set(payout.operationId, payout.toCell());
            payoutStorage.payoutQueryToOperation.set(newQueryId, payout.operationId);
            if (payout.kind == 1) {
                order.sellerPayoutStatus = 2;
            } else if (payout.kind == 2) {
                order.platformPayoutStatus = 2;
            } else {
                order.refundStatus = 2;
            }
            if (payout.kind == 3) {
                order.status = 8;
            } else if (order.sellerPayoutStatus == 2 && order.platformPayoutStatus == 2) {
                order.status = 5;
            } else {
                order.status = 4;
            }
            orderStorage.orders.set(order.id, order.toCell());
            purchase.orders = orderStorage.toCell();
            purchase.payoutStorage = payoutStorage.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.nextQueryId = newQueryId + 1;
            storage.save();

            if (payout.kind == 1) {
                val transfer = createMessage({
                    bounce: BounceMode.RichBounce,
                    value: payout.amount,
                    dest: payout.beneficiary,
                    body: SellerPayoutV2 {
                        orderId: payout.orderId,
                        operationId: payout.operationId,
                        queryId: payout.queryId,
                    },
                });
                transfer.send(SEND_MODE_PAY_FEES_SEPARATELY);
            } else if (payout.kind == 2) {
                val transfer = createMessage({
                    bounce: BounceMode.RichBounce,
                    value: payout.amount,
                    dest: payout.beneficiary,
                    body: PlatformPayoutV2 {
                        orderId: payout.orderId,
                        operationId: payout.operationId,
                        queryId: payout.queryId,
                    },
                });
                transfer.send(SEND_MODE_PAY_FEES_SEPARATELY);
            } else {
                val transfer = createMessage({
                    bounce: BounceMode.RichBounce,
                    value: payout.amount,
                    dest: payout.beneficiary,
                    body: BuyerRefundV2 {
                        orderId: payout.orderId,
                        operationId: payout.operationId,
                        queryId: payout.queryId,
                    },
                });
                transfer.send(SEND_MODE_PAY_FEES_SEPARATELY);
            }
        }

        PublishProductV2 => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            assert (storage.escrowConfigured) throw ErrorsV2.InvalidRelease;
            val publishExtra = msg.extra.load();
            assert (publishExtra.price > 0) throw ErrorsV2.InvalidRelease;
            assert (
                publishExtra.kind == 1 || publishExtra.kind == 2 || publishExtra.kind == 3
            ) throw ErrorsV2.InvalidRelease;

            // Reserve the NFT Item before asking Escrow to create its custody record.
            val existing = storage.assetListings.get(msg.nftItem);
            assert (!existing.isFound) throw ErrorsV2.AssetAlreadyEscrowed;

            val productId = storage.nextProductId;
            val queryId = storage.nextQueryId;
            assert (msg.expectedProductId == productId) throw ErrorsV2.InvalidRelease;
            assert (msg.queryId == queryId) throw ErrorsV2.InvalidRelease;
            val purchase = storage.purchaseStorage.load();
            val orderStorage = purchase.orders.load();
            assert (productId > 0 && queryId > 0) throw ErrorsV2.InvalidRelease;
            assert (
                !orderStorage.paymentQueryToOrder.get(queryId).isFound
            ) throw ErrorsV2.InvalidRelease;

            val product = MarketplaceV2Product {
                id: productId,
                seller: in.senderAddress,
                nftItem: msg.nftItem,
                price: publishExtra.price,
                escrowId: 0,
                queryId,
                refundQueryId: 0,
                status: 1,
                createdAt: in.createdAt,
                extra: MarketplaceV2ProductExtra {
                    collection: msg.collection,
                    itemIndex: publishExtra.itemIndex,
                    kind: publishExtra.kind,
                }.toCell(),
            };

            storage.products.set(productId, product.toCell());
            storage.assetListings.set(msg.nftItem, productId);
            storage.queryToProduct.set(queryId, productId);
            storage.nextProductId = productId + 1;
            storage.nextQueryId = queryId + 1;
            storage.save();

            val createEscrow = createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.05"),
                dest: storage.escrow,
                body: CreateEscrowV2 {
                    productId,
                    nftItem: msg.nftItem,
                    collection: msg.collection,
                    seller: in.senderAddress,
                    queryId,
                    extra: CreateEscrowV2Extra {
                        itemIndex: publishExtra.itemIndex,
                        kind: publishExtra.kind,
                    }.toCell(),
                },
            });
            createEscrow.send(SEND_MODE_REGULAR);
        }

        PublishProductV4 => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            assert (storage.escrowConfigured) throw ErrorsV2.InvalidRelease;
            val publishExtra = msg.extra.load();
            assert (publishExtra.price > 0) throw ErrorsV2.InvalidRelease;
            assert (
                publishExtra.kind == 1 || publishExtra.kind == 2 || publishExtra.kind == 3
            ) throw ErrorsV2.InvalidRelease;

            // Reserve the NFT Item before asking Escrow to create its custody record.
            val existing = storage.assetListings.get(msg.nftItem);
            assert (!existing.isFound) throw ErrorsV2.AssetAlreadyEscrowed;

            val productId = storage.nextProductId;
            val queryId = storage.nextQueryId;
            assert (msg.expectedProductId == productId) throw ErrorsV2.InvalidRelease;
            assert (msg.queryId == queryId) throw ErrorsV2.InvalidRelease;
            var purchase = storage.purchaseStorage.load();
            var termsStorage = purchase.payoutStorage.load();
            val now = blockchain.now();
            assert (publishExtra.expiresAt == 0 || (publishExtra.expiresAt >= now + 60 && publishExtra.expiresAt <= now + 31536000)) throw ErrorsV2.InvalidRelease;
            assert (publishExtra.anchorMicros <= 1000000000000000) throw ErrorsV2.InvalidRelease;
            if (publishExtra.anchorMicros > 0) {
                assert (termsStorage.rateExpiresAtV4 > now) throw ErrorsV2.InvalidRelease;
                assert (publishExtra.price == anchoredPriceV4(publishExtra.anchorMicros, termsStorage.tonRateMicrosV4)) throw ErrorsV2.InvalidRelease;
            }
            val orderStorage = purchase.orders.load();
            assert (productId > 0 && queryId > 0) throw ErrorsV2.InvalidRelease;
            assert (
                !orderStorage.paymentQueryToOrder.get(queryId).isFound
            ) throw ErrorsV2.InvalidRelease;

            val product = MarketplaceV2Product {
                id: productId,
                seller: in.senderAddress,
                nftItem: msg.nftItem,
                price: publishExtra.price,
                escrowId: 0,
                queryId,
                refundQueryId: 0,
                status: 1,
                createdAt: in.createdAt,
                extra: MarketplaceV2ProductExtra {
                    collection: msg.collection,
                    itemIndex: publishExtra.itemIndex,
                    kind: publishExtra.kind,
                }.toCell(),
            };

            termsStorage.listingTermsV4.set(productId, ListingTermsV4 {expiresAt: publishExtra.expiresAt, anchorMicros: publishExtra.anchorMicros}.toCell());
            purchase.payoutStorage = termsStorage.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.products.set(productId, product.toCell());
            storage.assetListings.set(msg.nftItem, productId);
            storage.queryToProduct.set(queryId, productId);
            storage.nextProductId = productId + 1;
            storage.nextQueryId = queryId + 1;
            storage.save();

            val createEscrow = createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.05"),
                dest: storage.escrow,
                body: CreateEscrowV2 {
                    productId,
                    nftItem: msg.nftItem,
                    collection: msg.collection,
                    seller: in.senderAddress,
                    queryId,
                    extra: CreateEscrowV2Extra {
                        itemIndex: publishExtra.itemIndex,
                        kind: publishExtra.kind,
                    }.toCell(),
                },
            });
            createEscrow.send(SEND_MODE_REGULAR);
        }

        ChangeListingTermsV4 => {
            assert (in.valueCoins >= grams("0.02")) throw ErrorsV2.InvalidRelease;
            var storage = MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            var payouts = purchase.payoutStorage.load();
            val result = storage.products.get(msg.productId);
            assert (result.isFound) throw ErrorsV2.InvalidRelease;
            var product = MarketplaceV2Product.fromCell(result.loadValue());
            assert (product.seller == in.senderAddress && (product.status == 1 || product.status == 2)) throw ErrorsV2.InvalidRelease;
            val orders = purchase.orders.load();
            assert (!orders.productToOrder.get(product.id).isFound) throw ErrorsV2.InvalidRelease;
            val entry = payouts.listingTermsV4.get(product.id);
            var terms = ListingTermsV4 {expiresAt: 0, anchorMicros: 0};
            if (entry.isFound) { terms = ListingTermsV4.fromCell(entry.loadValue()); }
            assert (msg.expectedExpiry == terms.expiresAt && msg.expectedAnchorMicros == terms.anchorMicros && msg.expectedPrice == product.price) throw ErrorsV2.InvalidRelease;
            val now = blockchain.now();
            assert (msg.newExpiry == 0 || (msg.newExpiry >= now + 60 && msg.newExpiry <= now + 31536000)) throw ErrorsV2.InvalidRelease;
            assert (msg.newPrice > 0 && msg.newAnchorMicros <= 1000000000000000) throw ErrorsV2.InvalidRelease;
            if (msg.newAnchorMicros > 0) {
                assert (payouts.rateExpiresAtV4 > now && msg.newPrice == anchoredPriceV4(msg.newAnchorMicros, payouts.tonRateMicrosV4)) throw ErrorsV2.InvalidRelease;
            }
            product.price = msg.newPrice;
            payouts.listingTermsV4.set(product.id, ListingTermsV4 {expiresAt: msg.newExpiry, anchorMicros: msg.newAnchorMicros}.toCell());
            purchase.payoutStorage = payouts.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.products.set(product.id, product.toCell());
            storage.save();
        }

        ChangeListingPriceV4 => {
            assert (in.valueCoins >= grams("0.02")) throw ErrorsV2.InvalidRelease;
            var storage = lazy MarketplaceReserveStorageV3.load();
            val result = storage.products.get(msg.productId);
            assert (result.isFound) throw ErrorsV2.InvalidRelease;
            var product = MarketplaceV2Product.fromCell(result.loadValue());
            assert (in.senderAddress == product.seller) throw ErrorsV2.InvalidRelease;
            assert (product.status == 1 || product.status == 2) throw ErrorsV2.InvalidRelease;
            val terms = storage.purchaseStorage.load().payoutStorage.load().listingTermsV4.get(product.id);
            if (terms.isFound) { assert (ListingTermsV4.fromCell(terms.loadValue()).anchorMicros == 0) throw ErrorsV2.InvalidRelease; }
            assert (msg.newPrice > 0 && product.price == msg.expectedPrice) throw ErrorsV2.InvalidRelease;
            product.price = msg.newPrice;
            storage.products.set(product.id, product.toCell());
            storage.save();
        }

        CancelPendingListingV4 => {
            assert (in.valueCoins >= grams("0.15")) throw ErrorsV2.InvalidRefund;
            var storage = lazy MarketplaceReserveStorageV3.load();
            assert (storage.escrowConfigured) throw ErrorsV2.InvalidRefund;
            val result = storage.products.get(msg.productId);
            assert (result.isFound) throw ErrorsV2.InvalidRefund;
            var product = MarketplaceV2Product.fromCell(result.loadValue());
            assert (in.senderAddress == product.seller) throw ErrorsV2.InvalidRefund;
            // 7 is an in-flight cancellation, never purchasable. Repeating
            // the exact seller request can recover a lost escrow callback.
            assert (product.status == 1 || product.status == 7) throw ErrorsV2.InvalidRefund;
            product.status = 7;
            storage.products.set(product.id, product.toCell());
            storage.save();
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.08"),
                dest: storage.escrow,
                body: CancelPendingEscrowV4 {
                    productId: product.id, queryId: product.queryId,
                    nftItem: product.nftItem, seller: product.seller,
                },
            }).send(SEND_MODE_REGULAR);
        }

        PendingEscrowCancelledV4 => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            assert (in.senderAddress == storage.escrow && storage.escrowConfigured) throw ErrorsV2.InvalidRefund;
            val result = storage.products.get(msg.productId);
            assert (result.isFound && msg.escrowId > 0) throw ErrorsV2.InvalidRefund;
            var product = MarketplaceV2Product.fromCell(result.loadValue());
            assert (product.id == msg.productId && product.queryId == msg.queryId &&
                product.nftItem == msg.nftItem && product.seller == msg.seller) throw ErrorsV2.InvalidRefund;
            // Terminal/correlated duplicate callbacks cannot clear a new listing.
            if (product.status == 5 || product.status == 6) {
                assert (product.escrowId == msg.escrowId) throw ErrorsV2.InvalidRefund;
                return;
            }
            assert (product.status == 7) throw ErrorsV2.InvalidRefund;
            product.escrowId = msg.escrowId;
            if (!msg.alreadyDeposited) {
                product.status = 5;
                storage.products.set(product.id, product.toCell());
                val indexed = storage.assetListings.get(product.nftItem);
                if (indexed.isFound && indexed.loadValue() == product.id) {
                    storage.assetListings.delete(product.nftItem);
                }
                storage.save();
                return;
            }
            // The NFT arrived before cancellation. Never activate a sale;
            // reuse the existing confirmed seller-return lifecycle instead.
            val refundQueryId = storage.nextQueryId;
            val orders = purchase.orders.load();
            assert (refundQueryId > 0 && refundQueryId < (1 << 63)) throw ErrorsV2.InvalidRefund;
            assert (!purchase.refundQueryToProduct.get(refundQueryId).isFound &&
                !orders.paymentQueryToOrder.get(refundQueryId).isFound) throw ErrorsV2.InvalidRefund;
            product.status = 6;
            product.refundQueryId = refundQueryId;
            storage.products.set(product.id, product.toCell());
            purchase.refundQueryToProduct.set(refundQueryId, product.id);
            storage.purchaseStorage = purchase.toCell();
            storage.nextQueryId = refundQueryId + 1;
            storage.save();
            createMessage({
                bounce: BounceMode.RichBounce, value: grams("0.05"), dest: storage.escrow,
                body: RefundEscrowV2 {
                    escrowId: product.escrowId, productId: product.id,
                    queryId: refundQueryId, seller: product.seller,
                },
            }).send(SEND_MODE_REGULAR);
        }

        CancelProductV2 => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            assert (storage.escrowConfigured) throw ErrorsV2.InvalidRefund;
            val productResult = storage.products.get(msg.productId);
            assert (productResult.isFound) throw ErrorsV2.InvalidRefund;
            var product = MarketplaceV2Product.fromCell(productResult.loadValue());
            assert (
                in.senderAddress == product.seller || in.senderAddress == storage.owner
            ) throw ErrorsV2.InvalidRefund;

            var queryId: uint64 = 0;
            if (product.status == 2) {
                queryId = storage.nextQueryId;
                assert (queryId > 0) throw ErrorsV2.InvalidRefund;
                val existingQuery = purchase.refundQueryToProduct.get(queryId);
                val orderStorage = purchase.orders.load();
                assert (!existingQuery.isFound) throw ErrorsV2.InvalidRefund;
                assert (
                    !orderStorage.paymentQueryToOrder.get(queryId).isFound
                ) throw ErrorsV2.InvalidRefund;

                product.status = 6;
                product.refundQueryId = queryId;
                storage.products.set(msg.productId, product.toCell());
                purchase.refundQueryToProduct.set(queryId, msg.productId);
                storage.purchaseStorage = purchase.toCell();
                storage.nextQueryId = queryId + 1;
                storage.save();
            } else {
                // A seller can retry the exact same refund query after Escrow
                // reports a correlated NFT transfer bounce and restores Deposited.
                assert (product.status == 6) throw ErrorsV2.InvalidRefund;
                queryId = product.refundQueryId;
                assert (queryId > 0) throw ErrorsV2.InvalidRefund;
                val queryResult = purchase.refundQueryToProduct.get(queryId);
                assert (
                    queryResult.isFound && queryResult.loadValue() == msg.productId
                ) throw ErrorsV2.InvalidRefund;
            }

            val refundMessage = createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.05"),
                dest: storage.escrow,
                body: RefundEscrowV2 {
                    escrowId: product.escrowId,
                    productId: product.id,
                    queryId,
                    seller: product.seller,
                },
            });
            refundMessage.send(SEND_MODE_REGULAR);
        }

        EscrowDepositedV2 => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            assert (storage.escrowConfigured) throw ErrorsV2.InvalidRelease;
            assert (in.senderAddress == storage.escrow) throw ErrorsV2.InvalidReleaseConfirmation;

            val queryResult = storage.queryToProduct.get(msg.queryId);
            assert (queryResult.isFound) throw ErrorsV2.InvalidReleaseConfirmation;
            val productId = queryResult.loadValue();
            assert (productId == msg.productId) throw ErrorsV2.InvalidReleaseConfirmation;

            val productResult = storage.products.get(productId);
            assert (productResult.isFound) throw ErrorsV2.InvalidReleaseConfirmation;
            var product = MarketplaceV2Product.fromCell(productResult.loadValue());

            assert (product.id == msg.productId) throw ErrorsV2.InvalidReleaseConfirmation;
            assert (product.queryId == msg.queryId) throw ErrorsV2.InvalidReleaseConfirmation;
            assert (product.nftItem == msg.nftItem) throw ErrorsV2.InvalidReleaseConfirmation;
            assert (product.seller == msg.seller) throw ErrorsV2.InvalidReleaseConfirmation;
            assert (msg.escrowId > 0) throw ErrorsV2.InvalidReleaseConfirmation;

            if (product.status == 1) {
                product.escrowId = msg.escrowId;
                product.status = 2;
                storage.products.set(productId, product.toCell());
                storage.save();
            } else {
                // Deposit callback may race with seller cancellation. Record
                // the escrow identity without making the listing purchasable.
                if (product.status == 7) {
                    assert (product.escrowId == 0 || product.escrowId == msg.escrowId) throw ErrorsV2.InvalidReleaseConfirmation;
                    product.escrowId = msg.escrowId;
                    storage.products.set(productId, product.toCell());
                    storage.save();
                } else {
                    assert (product.status == 2 || product.status == 6 || product.status == 5) throw ErrorsV2.InvalidReleaseConfirmation;
                    assert (product.escrowId == msg.escrowId) throw ErrorsV2.InvalidReleaseConfirmation;
                }
            }

            val ack = createMessage({
                bounce: BounceMode.Only256BitsOfBody,
                value: grams("0.03"),
                dest: storage.escrow,
                body: EscrowDepositAckV2 {
                    escrowId: msg.escrowId,
                    productId: msg.productId,
                    nftItem: msg.nftItem,
                    seller: msg.seller,
                    queryId: msg.queryId,
                },
            });
            ack.send(SEND_MODE_REGULAR);
        }

        EscrowRefundedV2 => {
            var storage = lazy MarketplaceReserveStorageV3.load();
            var purchase = storage.purchaseStorage.load();
            var orderStorage = purchase.orders.load();
            var payoutStorage = purchase.payoutStorage.load();
            assert (storage.escrowConfigured) throw ErrorsV2.InvalidRefund;
            assert (in.senderAddress == storage.escrow) throw ErrorsV2.InvalidRefund;

            val orderQueryResult = orderStorage.refundQueryToOrder.get(msg.queryId);
            if (orderQueryResult.isFound) {
                val orderId = orderQueryResult.loadValue();
                val orderResult = orderStorage.orders.get(orderId);
                assert (orderResult.isFound) throw ErrorsV2.InvalidRefund;
                var order = MarketplaceV2Order.fromCell(orderResult.loadValue());
                val extra = order.extra.load();
                val parties = extra.parties.load();
                val asset = extra.asset.load();
                val operations = extra.operations.load();
                assert (order.productId == msg.productId) throw ErrorsV2.InvalidRefund;
                assert (asset.escrowId == msg.escrowId) throw ErrorsV2.InvalidRefund;
                assert (asset.nftItem == msg.nftItem) throw ErrorsV2.InvalidRefund;
                assert (parties.seller == msg.seller) throw ErrorsV2.InvalidRefund;
                assert (order.deliveryStatus == 3) throw ErrorsV2.InvalidRefund;

                val productResult = storage.products.get(order.productId);
                assert (productResult.isFound) throw ErrorsV2.InvalidRefund;
                var product = MarketplaceV2Product.fromCell(productResult.loadValue());
                assert (
                    (product.status == 6 || product.status == 5) &&
                    product.refundQueryId == msg.queryId
                ) throw ErrorsV2.InvalidRefund;
                if (product.status == 6) {
                    product.status = 5;
                    storage.products.set(product.id, product.toCell());
                    val listingResult = storage.assetListings.get(product.nftItem);
                    if (listingResult.isFound && listingResult.loadValue() == product.id) {
                        storage.assetListings.delete(product.nftItem);
                    }
                }

                val refundPayoutResult = payoutStorage
                    .payouts
                    .get(operations.buyerRefundOperationId);
                assert (refundPayoutResult.isFound) throw ErrorsV2.InvalidPayout;
                var refundPayout = MarketplaceV2Payout.fromCell(refundPayoutResult.loadValue());
                assert (
                    refundPayout.kind == 3 && refundPayout.beneficiary == parties.buyer
                ) throw ErrorsV2.InvalidPayout;
                assert (refundPayout.amount > 0) throw ErrorsV2.InvalidPayout;
                if (refundPayout.status == 0) {
                    refundPayout.queryId = operations.buyerRefundQueryId;
                    refundPayout.status = 2;
                    order.refundStatus = 2;
                    order.status = 8;
                    orderStorage.orders.set(order.id, order.toCell());
                    payoutStorage.payouts.set(refundPayout.operationId, refundPayout.toCell());
                    payoutStorage
                        .payoutQueryToOperation
                        .set(refundPayout.queryId, refundPayout.operationId);
                    purchase.orders = orderStorage.toCell();
                    purchase.payoutStorage = payoutStorage.toCell();
                    storage.purchaseStorage = purchase.toCell();
                    storage.save();

                    val buyerRefund = createMessage({
                        bounce: BounceMode.RichBounce,
                        value: refundPayout.amount,
                        dest: refundPayout.beneficiary,
                        body: BuyerRefundV2 {
                            orderId: refundPayout.orderId,
                            operationId: refundPayout.operationId,
                            queryId: refundPayout.queryId,
                        },
                    });
                    buyerRefund.send(SEND_MODE_PAY_FEES_SEPARATELY);

                    // The reserve has exactly two mutually exclusive custody states here:
                    // (1) a funded per-order vault, which must dispatch its own principal;
                    // (2) coordinator funding failure, where the exact 0.2 TON principal
                    // was already returned to this Marketplace before NFT return.
                    // Never dispatch from a failed/non-existent vault or refund twice.
                    val reserveResult = purchase.reserves.get(order.id);
                    assert (reserveResult.isFound) throw 743;
                    val reserve = MarketplaceReserveBindingV3.fromCell(reserveResult.loadValue());
                    if (reserve.status == 2 && reserve.vault != null) {
                        createMessage({
                            bounce: BounceMode.RichBounce,
                            value: grams("0.03"),
                            dest: reserve.vault!!,
                            body: DispatchReserveRefundV3 { orderId: order.id },
                        }).send(SEND_MODE_PAY_FEES_SEPARATELY);
                    } else {
                        // Status 3 follows the authenticated funding-failure callback;
                        // status 4 follows a verified direct allocation bounce
                        // that returned at least the full 0.2 TON principal.
                        assert (
                            (reserve.status == 3 && reserve.vault != null) ||
                            (reserve.status == 4 && reserve.vault == null)
                        ) throw 743;
                    }
                } else {
                    assert (
                        refundPayout.status == 2 || refundPayout.status == 3
                    ) throw ErrorsV2.InvalidPayout;
                }

                val orderRefundAck = createMessage({
                    bounce: BounceMode.Only256BitsOfBody,
                    value: grams("0.03"),
                    dest: storage.escrow,
                    body: EscrowRefundAckV2 {
                        escrowId: msg.escrowId,
                        productId: msg.productId,
                        queryId: msg.queryId,
                        nftItem: msg.nftItem,
                        seller: msg.seller,
                    },
                });
                orderRefundAck.send(SEND_MODE_REGULAR);
                return;
            }

            val queryResult = purchase.refundQueryToProduct.get(msg.queryId);
            assert (queryResult.isFound) throw ErrorsV2.InvalidRefund;
            val productId = queryResult.loadValue();
            assert (productId == msg.productId) throw ErrorsV2.InvalidRefund;
            val productResult = storage.products.get(productId);
            assert (productResult.isFound) throw ErrorsV2.InvalidRefund;
            var product = MarketplaceV2Product.fromCell(productResult.loadValue());

            assert (product.id == msg.productId) throw ErrorsV2.InvalidRefund;
            assert (product.refundQueryId == msg.queryId) throw ErrorsV2.InvalidRefund;
            assert (product.escrowId == msg.escrowId) throw ErrorsV2.InvalidRefund;
            assert (product.nftItem == msg.nftItem) throw ErrorsV2.InvalidRefund;
            assert (product.seller == msg.seller) throw ErrorsV2.InvalidRefund;

            if (product.status == 6) {
                product.status = 5;
                storage.products.set(productId, product.toCell());
                val listingResult = storage.assetListings.get(product.nftItem);
                if (listingResult.isFound && listingResult.loadValue() == productId) {
                    storage.assetListings.delete(product.nftItem);
                }
                storage.save();
            } else {
                // Keep the query index so an exact duplicate callback can be re-ACKed.
                assert (product.status == 5) throw ErrorsV2.InvalidRefund;
            }

            val ack = createMessage({
                bounce: BounceMode.Only256BitsOfBody,
                value: grams("0.03"),
                dest: storage.escrow,
                body: EscrowRefundAckV2 {
                    escrowId: msg.escrowId,
                    productId: msg.productId,
                    queryId: msg.queryId,
                    nftItem: msg.nftItem,
                    seller: msg.seller,
                },
            });
            ack.send(SEND_MODE_REGULAR);
        }

        else => {
            assert (in.body.isEmpty()) throw ErrorsV2.InvalidMessage;
        }
    }
}

fun onBouncedMessage(in: InMessageBounced) {
    var storage = lazy MarketplaceReserveStorageV3.load();

    if (!storage.escrowConfigured) {
        return;
    }
    if (in.bouncedBody.remainingBitsCount() < 32) {
        return;
    }
    if (in.bouncedBody.preloadUint(32) != 0xfffffffe) {
        return;
    }

    // Only an exact bounced CreateEscrowV2 request can safely release a
    // pending listing reservation. Refund-request bounces are left in
    // ManualReview: the NFT may already have returned if its callback raced.
    try {
        val rich = lazy RichBounceBody.fromSlice(in.bouncedBody);
        val originalBody = rich.originalBody;
        var originalSlice = originalBody.beginParse();
        if (originalSlice.remainingBitsCount() < 32) {
            return;
        }
        val opcode = originalSlice.loadUint(32);

        // Direct coordinator rejection: the allocation never created a Vault.
        // Only a rich bounce of the original 0.28 TON allocation from the
        // configured coordinator may enter this seller-return recovery path.
        if (opcode == 0x72730601) {
            var purchase = storage.purchaseStorage.load();
            if (!purchase.coordinatorConfigured || in.senderAddress != purchase.coordinator) {
                return;
            }
            val originalInfo = RichBounceOriginalMsgInfo.fromCell(rich.originalInfo);
            if (originalInfo.valueCoins != grams("0.28")) {
                return;
            }
            val allocate = AllocateReserveV3.fromCell(originalBody);
            val reserveResult = purchase.reserves.get(allocate.orderId);
            if (!reserveResult.isFound) {
                return;
            }
            var binding = MarketplaceReserveBindingV3.fromCell(reserveResult.loadValue());
            if (
                binding.status != 1 || binding.vault != null ||
                binding.paymentHash != allocate.paymentHash
            ) {
                return;
            }
            var orders = purchase.orders.load();
            var payouts = purchase.payoutStorage.load();
            val orderResult = orders.orders.get(allocate.orderId);
            if (!orderResult.isFound) {
                return;
            }
            var order = MarketplaceV2Order.fromCell(orderResult.loadValue());
            val extra = order.extra.load();
            val parties = extra.parties.load();
            val asset = extra.asset.load();
            val settlement = extra.settlement.load();
            val operations = extra.operations.load();
            val productResult = storage.products.get(order.productId);
            if (!productResult.isFound) {
                return;
            }
            var product = MarketplaceV2Product.fromCell(productResult.loadValue());
            val refundResult = payouts.payouts.get(operations.buyerRefundOperationId);
            if (!refundResult.isFound) {
                return;
            }
            var refund = MarketplaceV2Payout.fromCell(refundResult.loadValue());
            val queryId = storage.nextQueryId;
            if (
                order.status != 2 || order.deliveryStatus != 1 || order.refundStatus != 0 ||
                parties.buyer != allocate.buyer ||
                product.status != 3 || product.escrowId != asset.escrowId ||
                refund.kind != 3 || refund.status != 0 ||
                refund.beneficiary != parties.buyer ||
                queryId == 0 || orders.refundQueryToOrder.get(queryId).isFound ||
                orders.paymentQueryToOrder.get(queryId).isFound
            ) {
                return;
            }

            if (in.valueCoins < grams("0.2")) {
                // Authenticated deficient bounce: block late allocation callbacks.
                // Only a fresh owner-funded recovery can advance this order.
                binding.status = 5;
                purchase.reserves.set(order.id, binding.toCell());
                storage.purchaseStorage = purchase.toCell();
                storage.save();
                return;
            }

            // A direct rich bounce returned at least the exact principal.
            // The operational portion can be consumed by execution fees.
            // Status 4 records a failed direct allocation with NO Vault.
            refund.amount = settlement.gross + settlement.processingReserve;
            payouts.payouts.set(refund.operationId, refund.toCell());
            order.status = 6;
            order.deliveryStatus = 3;
            order.refundStatus = 1;
            orders.orders.set(order.id, order.toCell());
            orders.refundQueryToOrder.set(queryId, order.id);
            purchase.refundQueryToProduct.set(queryId, order.productId);
            product.status = 6;
            product.refundQueryId = queryId;
            storage.products.set(product.id, product.toCell());
            binding.status = 4;
            purchase.reserves.set(order.id, binding.toCell());
            purchase.orders = orders.toCell();
            purchase.payoutStorage = payouts.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.nextQueryId = queryId + 1;
            storage.save();

            // Buyer refund is still gated on Escrow's authenticated NFT
            // seller-return callback; never release the NFT to the buyer.
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.05"),
                dest: storage.escrow,
                body: RefundEscrowV2 {
                    escrowId: asset.escrowId,
                    productId: order.productId,
                    queryId,
                    seller: parties.seller,
                },
            }).send(SEND_MODE_PAY_FEES_SEPARATELY);
            return;
        }

        if (opcode == 0x71b00101 || opcode == 0x71b00102 || opcode == 0x71b00104) {
            var purchase = storage.purchaseStorage.load();
            var orderStorage = purchase.orders.load();
            var payoutStorage = purchase.payoutStorage.load();

            if (opcode == 0x71b00101) {
                val bounced = lazy SellerPayoutV2.fromCell(originalBody);
                val payoutResult = payoutStorage.payouts.get(bounced.operationId);
                if (!payoutResult.isFound) {
                    return;
                }
                var payout = MarketplaceV2Payout.fromCell(payoutResult.loadValue());
                if (
                    payout.kind != 1 || payout.orderId != bounced.orderId ||
                    payout.beneficiary != in.senderAddress ||
                    payout.queryId != bounced.queryId ||
                    payout.status != 2
                ) {
                    return;
                }
                val orderResult = orderStorage.orders.get(bounced.orderId);
                if (!orderResult.isFound) {
                    return;
                }
                var order = MarketplaceV2Order.fromCell(orderResult.loadValue());
                if (order.deliveryStatus != 2) {
                    return;
                }
                payout.status = 3;
                order.sellerPayoutStatus = 3;
                order.status = 4;
                payoutStorage.payouts.set(payout.operationId, payout.toCell());
                orderStorage.orders.set(order.id, order.toCell());
            } else if (opcode == 0x71b00102) {
                val bounced = lazy PlatformPayoutV2.fromCell(originalBody);
                val payoutResult = payoutStorage.payouts.get(bounced.operationId);
                if (!payoutResult.isFound) {
                    return;
                }
                var payout = MarketplaceV2Payout.fromCell(payoutResult.loadValue());
                if (
                    payout.kind != 2 || payout.orderId != bounced.orderId ||
                    payout.beneficiary != in.senderAddress ||
                    payout.queryId != bounced.queryId ||
                    payout.status != 2
                ) {
                    return;
                }
                val orderResult = orderStorage.orders.get(bounced.orderId);
                if (!orderResult.isFound) {
                    return;
                }
                var order = MarketplaceV2Order.fromCell(orderResult.loadValue());
                if (order.deliveryStatus != 2) {
                    return;
                }
                payout.status = 3;
                order.platformPayoutStatus = 3;
                order.status = 4;
                payoutStorage.payouts.set(payout.operationId, payout.toCell());
                orderStorage.orders.set(order.id, order.toCell());
            } else {
                val bounced = lazy BuyerRefundV2.fromCell(originalBody);
                val payoutResult = payoutStorage.payouts.get(bounced.operationId);
                if (!payoutResult.isFound) {
                    return;
                }
                var payout = MarketplaceV2Payout.fromCell(payoutResult.loadValue());
                if (
                    payout.kind != 3 || payout.orderId != bounced.orderId ||
                    payout.beneficiary != in.senderAddress ||
                    payout.queryId != bounced.queryId ||
                    payout.status != 2
                ) {
                    return;
                }
                val orderResult = orderStorage.orders.get(bounced.orderId);
                if (!orderResult.isFound) {
                    return;
                }
                var order = MarketplaceV2Order.fromCell(orderResult.loadValue());
                if (order.deliveryStatus != 3 || order.refundStatus != 2) {
                    return;
                }
                payout.status = 3;
                order.refundStatus = 3;
                order.status = 6;
                payoutStorage.payouts.set(payout.operationId, payout.toCell());
                orderStorage.orders.set(order.id, order.toCell());
            }

            purchase.orders = orderStorage.toCell();
            purchase.payoutStorage = payoutStorage.toCell();
            storage.purchaseStorage = purchase.toCell();
            storage.save();
            return;
        }

        // Listing creation bounces are accepted only from the configured Escrow.
        if (in.senderAddress != storage.escrow) {
            return;
        }

        if (opcode == 0x71b00002) {
            val release = lazy ReleaseEscrowV2.fromCell(originalBody);
            var purchase = storage.purchaseStorage.load();
            // A release can only have been legitimately sent after the
            // coordinator confirmed this order's funded reserve vault.
            val reserveResult = purchase.reserves.get(release.orderId);
            if (!reserveResult.isFound) {
                return;
            }
            val reserve = MarketplaceReserveBindingV3.fromCell(reserveResult.loadValue());
            if (reserve.status != 2 || reserve.vault == null) {
                return;
            }
            var orderStorage = purchase.orders.load();
            val orderResult = orderStorage.orders.get(release.orderId);
            if (!orderResult.isFound) {
                return;
            }
            var order = MarketplaceV2Order.fromCell(orderResult.loadValue());
            val extra = order.extra.load();
            val parties = extra.parties.load();
            val asset = extra.asset.load();
            val operations = extra.operations.load();
            val productResult = storage.products.get(release.productId);
            if (!productResult.isFound) {
                return;
            }
            var product = MarketplaceV2Product.fromCell(productResult.loadValue());
            if (
                order.status == 2 && order.deliveryStatus == 1 &&
                order.productId == release.productId &&
                asset.escrowId == release.escrowId &&
                asset.nftItem == product.nftItem &&
                parties.buyer == release.buyer &&
                operations.releaseQueryId == release.queryId &&
                product.status == 3 &&
                product.escrowId == release.escrowId
            ) {
                // A genuine RichBounce from the configured Escrow means the
                // ReleaseEscrowV2 receiver transaction did not commit. The
                // Escrow therefore remains the recorded custodian; request its
                // normal seller-return path and wait for EscrowRefundedV2
                // before dispatching the buyer's refund.
                val returnQueryId = storage.nextQueryId;
                if (
                    returnQueryId == 0 ||
                    orderStorage.paymentQueryToOrder.get(returnQueryId).isFound ||
                    orderStorage.refundQueryToOrder.get(returnQueryId).isFound
                ) {
                    return;
                }
                order.status = 6;
                order.deliveryStatus = 3;
                order.refundStatus = 1;
                orderStorage.orders.set(order.id, order.toCell());
                orderStorage.refundQueryToOrder.set(returnQueryId, order.id);
                purchase.refundQueryToProduct.set(returnQueryId, order.productId);
                purchase.orders = orderStorage.toCell();

                product.status = 6;
                product.refundQueryId = returnQueryId;
                storage.products.set(product.id, product.toCell());
                storage.purchaseStorage = purchase.toCell();
                storage.nextQueryId = returnQueryId + 1;
                storage.save();

                val returnNft = createMessage({
                    bounce: BounceMode.RichBounce,
                    value: grams("0.05"),
                    dest: storage.escrow,
                    body: RefundEscrowV2 {
                        escrowId: release.escrowId,
                        productId: release.productId,
                        queryId: returnQueryId,
                        seller: parties.seller,
                    },
                });
                returnNft.send(SEND_MODE_REGULAR);
            }
            return;
        }

        if (opcode == 0x71b00001) {
            val create = lazy CreateEscrowV2.fromCell(originalBody);
            val queryResult = storage.queryToProduct.get(create.queryId);
            if (!queryResult.isFound) {
                return;
            }
            val productId = queryResult.loadValue();
            val productResult = storage.products.get(productId);
            if (!productResult.isFound) {
                return;
            }

            var product = MarketplaceV2Product.fromCell(productResult.loadValue());
            val productExtra = product.extra.load();
            val createExtra = create.extra.load();
            if (
                (product.status == 1 || product.status == 7) && product.id == create.productId &&
                product.queryId == create.queryId &&
                product.nftItem == create.nftItem &&
                productExtra.collection == create.collection &&
                productExtra.itemIndex == createExtra.itemIndex &&
                productExtra.kind == createExtra.kind &&
                product.seller == create.seller
            ) {
                product.status = 5;
                storage.products.set(productId, product.toCell());

                val listingResult = storage.assetListings.get(product.nftItem);
                if (listingResult.isFound && listingResult.loadValue() == productId) {
                    storage.assetListings.delete(product.nftItem);
                }
                storage.queryToProduct.delete(create.queryId);
                storage.save();
            }
        }
    } catch {
        // A malformed or mismatched bounce must not mutate product or NFT indexes.
    }
}

// Getter-only purchase readiness introspection. No state mutation or fund movement.
get fun purchaseSchemaVersionV3(): uint16 {
    return MarketplaceReserveStorageV3.load().purchaseStorage.load().schemaVersion;
}

get fun nextOrderIdV3(): uint64 {
    return MarketplaceReserveStorageV3.load().purchaseStorage.load().nextOrderId;
}

get fun nextPayoutOperationIdV3(): uint64 {
    return MarketplaceReserveStorageV3.load().purchaseStorage.load().nextOperationId;
}

get fun paymentQueryUsedV3(queryId: uint64): bool {
    val purchase = MarketplaceReserveStorageV3.load().purchaseStorage.load();
    val orders = purchase.orders.load();
    val payouts = purchase.payoutStorage.load();
    return orders.paymentQueryToOrder.get(queryId).isFound ||
        payouts.payoutQueryToOperation.get(queryId).isFound;
}

get fun ownerV2(): address {
    return MarketplaceReserveStorageV3.load().owner;
}

get fun nextProductIdV2(): uint64 {
    return MarketplaceReserveStorageV3.load().nextProductId;
}

get fun nextQueryIdV2(): uint64 {
    return MarketplaceReserveStorageV3.load().nextQueryId;
}

get fun escrowV2(): address {
    return MarketplaceReserveStorageV3.load().escrow;
}

get fun escrowConfiguredV2(): bool {
    return MarketplaceReserveStorageV3.load().escrowConfigured;
}

get fun treasuryV2(): address {
    return MarketplaceReserveStorageV3.load().purchaseStorage.load().treasury;
}

get fun treasuryConfiguredV2(): bool {
    return MarketplaceReserveStorageV3.load().purchaseStorage.load().treasuryConfigured;
}

get fun payoutV2(operationId: uint64): MarketplaceV2Payout? {
    val purchase = MarketplaceReserveStorageV3.load().purchaseStorage.load();
    val payoutStorage = purchase.payoutStorage.load();
    val result = payoutStorage.payouts.get(operationId);
    if (!result.isFound) {
        return null;
    }
    return MarketplaceV2Payout.fromCell(result.loadValue());
}

get fun orderV2(orderId: uint64): MarketplaceV2Order? {
    val purchase = MarketplaceReserveStorageV3.load().purchaseStorage.load();
    val orderStorage = purchase.orders.load();
    val result = orderStorage.orders.get(orderId);
    if (!result.isFound) {
        return null;
    }
    return MarketplaceV2Order.fromCell(result.loadValue());
}

// Resolve the immutable order ID from its unique product reservation.
// Indexers use this getter instead of guessing order IDs from transaction order.
// Return the exact persisted order cell for external indexers.
// This avoids guessing how nested order structs are flattened onto the TVM stack;
// callers decode the returned cell using the contract's declared Tolk structs.
get fun orderCellV2(orderId: uint64): cell? {
    val purchase = MarketplaceReserveStorageV3.load().purchaseStorage.load();
    val orderStorage = purchase.orders.load();
    val result = orderStorage.orders.get(orderId);
    if (!result.isFound) {
        return null;
    }
    return result.loadValue();
}

get fun orderIdForProductV2(productId: uint64): uint64? {
    val purchase = MarketplaceReserveStorageV3.load().purchaseStorage.load();
    val orderStorage = purchase.orders.load();
    val result = orderStorage.productToOrder.get(productId);
    if (!result.isFound) {
        return null;
    }
    return result.loadValue();
}

get fun productStatusV2(productId: uint64): uint8? {
    val result = MarketplaceReserveStorageV3.load().products.get(productId);
    if (!result.isFound) {
        return null;
    }
    return MarketplaceV2Product.fromCell(result.loadValue()).status;
}

get fun productEscrowIdV2(productId: uint64): uint64? {
    val result = MarketplaceReserveStorageV3.load().products.get(productId);
    if (!result.isFound) {
        return null;
    }
    return MarketplaceV2Product.fromCell(result.loadValue()).escrowId;
}

get fun productQueryIdV2(productId: uint64): uint64? {
    val result = MarketplaceReserveStorageV3.load().products.get(productId);
    if (!result.isFound) {
        return null;
    }
    return MarketplaceV2Product.fromCell(result.loadValue()).queryId;
}

get fun productV2(productId: uint64): MarketplaceV2Product? {
    val result = MarketplaceReserveStorageV3.load().products.get(productId);
    if (!result.isFound) {
        return null;
    }
    return MarketplaceV2Product.fromCell(result.loadValue());
}

get fun assetProductIdV2(nftItem: address): uint64? {
    val result = MarketplaceReserveStorageV3.load().assetListings.get(nftItem);
    if (!result.isFound) {
        return null;
    }
    return result.loadValue();
}

get fun reserveCoordinatorV3(): address? {
    val purchase = MarketplaceReserveStorageV3.load().purchaseStorage.load();
    if (!purchase.coordinatorConfigured) {
        return null;
    }
    return purchase.coordinator;
}

get fun purchaseReserveV3(orderId: uint64): MarketplaceReserveBindingV3? {
    val found = MarketplaceReserveStorageV3.load().purchaseStorage.load().reserves.get(orderId);
    if (!found.isFound) {
        return null;
    }
    return MarketplaceReserveBindingV3.fromCell(found.loadValue());
}

get fun marketplaceReserveVaultV3(orderId: uint64): address? {
    val found = MarketplaceReserveStorageV3.load().purchaseStorage.load().reserves.get(orderId);
    if (!found.isFound) {
        return null;
    }
    return MarketplaceReserveBindingV3.fromCell(found.loadValue()).vault;
}

get fun marketplaceReserveStatusV3(orderId: uint64): uint8 {
    val found = MarketplaceReserveStorageV3.load().purchaseStorage.load().reserves.get(orderId);
    if (!found.isFound) {
        return 0;
    }
    return MarketplaceReserveBindingV3.fromCell(found.loadValue()).status;
}

get fun marketplaceReserveCoordinatorV3(): address {
    return MarketplaceReserveStorageV3.load().purchaseStorage.load().coordinator;
}

get fun marketplaceReserveCoordinatorConfiguredV3(): bool {
    return MarketplaceReserveStorageV3.load().purchaseStorage.load().coordinatorConfigured;
}

get fun listingLifecycleVersionV4(): uint16 { return 4; }

get fun listingHasOrderV4(productId: uint64): bool {
    val purchase = MarketplaceReserveStorageV3.load().purchaseStorage.load();
    val orders = purchase.orders.load();
    return orders.productToOrder.get(productId).isFound;
}

get fun marketplaceFeeBpsV4(): uint16 { return MarketplaceReserveStorageV3.load().feeBpsV4; }

get fun listingExpiryV4(productId: uint64): uint32 {
    val entry = MarketplaceReserveStorageV3.load().purchaseStorage.load().payoutStorage.load().listingTermsV4.get(productId);
    if (!entry.isFound) { return 0; }
    return ListingTermsV4.fromCell(entry.loadValue()).expiresAt;
}

get fun listingAnchorMicrosV4(productId: uint64): uint64 {
    val entry = MarketplaceReserveStorageV3.load().purchaseStorage.load().payoutStorage.load().listingTermsV4.get(productId);
    if (!entry.isFound) { return 0; }
    return ListingTermsV4.fromCell(entry.loadValue()).anchorMicros;
}

get fun listingEffectivePriceV4(productId: uint64): coins {
    val storage = MarketplaceReserveStorageV3.load();
    val found = storage.products.get(productId);
    if (!found.isFound) { return 0; }
    val product = MarketplaceV2Product.fromCell(found.loadValue());
    if (product.status != 1 && product.status != 2) { return product.price; }
    val payouts = storage.purchaseStorage.load().payoutStorage.load();
    val entry = payouts.listingTermsV4.get(productId);
    if (!entry.isFound) { return product.price; }
    val terms = ListingTermsV4.fromCell(entry.loadValue());
    if (terms.expiresAt > 0 && blockchain.now() >= terms.expiresAt) { return 0; }
    if (terms.anchorMicros == 0) { return product.price; }
    if (payouts.rateExpiresAtV4 <= blockchain.now() || payouts.tonRateMicrosV4 == 0) { return 0; }
    return anchoredPriceV4(terms.anchorMicros, payouts.tonRateMicrosV4);
}

get fun tonUsdtRateMicrosV4(): uint64 {
    val payouts = MarketplaceReserveStorageV3.load().purchaseStorage.load().payoutStorage.load();
    if (payouts.rateExpiresAtV4 <= blockchain.now()) { return 0; }
    return payouts.tonRateMicrosV4;
}

get fun tonUsdtRateExpiresAtV4(): uint32 {
    return MarketplaceReserveStorageV3.load().purchaseStorage.load().payoutStorage.load().rateExpiresAtV4;
}

get fun priceOracleAddressV4(): address? {
    return MarketplaceReserveStorageV3.load().purchaseStorage.load().payoutStorage.load().priceOracleV4;
}
get fun tonUsdtRateObservedAtV4(): uint32 {
    return MarketplaceReserveStorageV3.load().purchaseStorage.load().payoutStorage.load().rateObservedAtV4;
}
