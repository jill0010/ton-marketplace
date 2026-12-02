import "@acton/env"
import "@acton/io"
import "@acton/fmt"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/types"
import "@wrappers/MarketplaceV2.gen"

fun main() {
    val buyer = parseAddress("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu");
    val seller = parseAddress("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0");
    val marketplaceAddress = parseAddress("kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM");
    val coordinatorAddress = parseAddress("kQAf8UiIUcRFbz785xPQKfThpwamSJ1UiMo_XuldhcJn3td4");
    val nftItem = parseAddress("0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764");
    assert ((env<int>("V3_F03_NETWORK_GLOBAL_ID") ?? 0) == -3) throw 921;
    val marketplace = MarketplaceV2 { address: marketplaceAddress };
    // The fixture's product ID and resulting order ID are monotonic. Resolve
    // both from the unique NFT Item instead of assuming either starts at 1.
    val productIdResult = marketplace.assetProductIdV2(nftItem);
    assert (productIdResult != null) throw 928;
    val productId = productIdResult!!;
    assert (productId == 1) throw 928;
    val orderIdResult = marketplace.orderIdForProductV2(productId);
    println("V3 purchase verifier lookup: productId={}, orderId={}", productId, orderIdResult);
    assert (orderIdResult != null) throw 929;
    val orderId = orderIdResult!!;
    assert (orderId == 1) throw 929;
    val orderCell = marketplace.orderCellV2(orderId);
    assert (orderCell != null) throw 930;
    val order = MarketplaceV2Order.fromCell(orderCell!!);
    val extra = order.extra.load();
    val parties = extra.parties.load();
    val asset = extra.asset.load();
    val settlement = extra.settlement.load();
    assert (parties.buyer == buyer && parties.seller == seller) throw 923;
    assert (parties.treasury == marketplace.treasuryV2()) throw 923;
    assert (asset.nftItem == nftItem && asset.itemIndex > 0) throw 923;
    assert (settlement.gross == grams("0.01")) throw 923;
    assert (settlement.processingReserve == grams("0.2")) throw 923;
    assert (settlement.sellerProceeds + settlement.platformFee == settlement.gross) throw 923;
    assert (order.deliveryStatus == 2 && order.status == 5) throw 924;
    assert (order.sellerPayoutStatus == 2 && order.platformPayoutStatus == 2) throw 924;
    val nft = net.runGetMethod<tuple>(nftItem, "get_nft_data");
    assert ((nft.get(3) as address) == buyer) throw 925;

    val marketplaceReserveStatus = net.runGetMethod<uint8>(
        marketplace.address,
        "marketplaceReserveStatusV3",
        [orderId],
    );
    val marketplaceVault = net.runGetMethod<address?>(
        marketplace.address,
        "marketplaceReserveVaultV3",
        [orderId],
    )!!;
    val coordinatorStatus = net.runGetMethod<uint8>(
        coordinatorAddress,
        "reserveCoordinatorStatusV3",
        [orderId],
    );
    val coordinatorVault = net.runGetMethod<address?>(
        coordinatorAddress,
        "reserveCoordinatorVaultV3",
        [orderId],
    )!!;
    assert (marketplaceReserveStatus == 2 && coordinatorStatus == 2) throw 926;
    assert (marketplaceVault == coordinatorVault) throw 926;
    assert (net.runGetMethod<uint8>(coordinatorVault, "reserveVaultStatusV3") == 2) throw 927;
    assert (net.runGetMethod<coins>(coordinatorVault, "reserveVaultPrincipalV3") == grams("0.2")) throw 927;
    assert (net.runGetMethod<coins>(coordinatorVault, "reserveVaultInFlightV3") == grams("0.2")) throw 927;
    assert (net.runGetMethod<coins>(coordinatorVault, "reserveVaultAvailableV3") == 0) throw 927;

    println("V3_TESTNET_PRODUCT_ID: {}", productId);
    println("V3_TESTNET_ORDER_ID: {}", orderId);
    println("V3_TESTNET_VAULT_ADDRESS: {}", coordinatorVault);
    println("V3 Testnet purchase, NFT buyer ownership, payout dispatch and isolated 0.2 TON reserve verified.");
    println("Reserve is in-flight pending actual buyer receipt attestation; this is not yet final settlement.");
}
