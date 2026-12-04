// Configure only the two previously verified official gift collections.
// No NFT transfer, purchase, deployment or settlement.
import "@acton/env"
import "@acton/fmt"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@wrappers/MarketplaceV2.gen"
import "@wrappers/NFTEscrowV2.gen"

// Validate both official reference items before initiating any wallet transaction.
// An item code is never accepted solely because its collection address was supplied.
fun preflightGift(collection: address, code: cell, item: address, index: uint256) {
    val data = net.runGetMethod<tuple>(item, "get_nft_data");
    assert ((data.get(0) as int) == -1 && (data.get(1) as int) == index && (data.get(2) as address) == collection) throw 402;
    val cfg = beginCell().storeUint(index, 256).storeAddress(collection).endCell();
    val state: ContractState = { code: code, data: beginCell().storeRef(cfg).storeUint(0, 1).endCell() };
    assert (AutoDeployAddress { workchain: 0, stateInit: state }.calculateAddress() == item) throw 402;
}

fun configureGift(escrow: NFTEscrowV2, admin: address, collection: address, code: cell) {
    // Escrow requires: paused collection -> registered code -> enabled collection.
    // Wait for each full on-chain trace, not only the wallet external transaction.
    val paused = escrow.sendSetCollectionStatusV2(admin, collection, 2, { value: grams("0.05") });
    paused.waitForTrace();
    val configured = escrow.sendSetCollectionItemCodeV2(admin, collection, 3, code, { value: grams("0.05") });
    configured.waitForTrace();
    val enabled = escrow.sendSetCollectionStatusV2(admin, collection, 1, { value: grams("0.05") });
    enabled.waitForTrace();
    println("Collection configuration submitted: {}", collection);
}

fun main() {
    assert (env<bool>("V3_MAINNET_COLLECTION_CONFIG_APPROVED") ?? false) throw 401;
    // Explicit interactive Mainnet approval is mandatory; no testnet replay.
    assert (env<bool>("V3_MAINNET_GIFT_ADMIN_WALLET_CONFIRMED") ?? false) throw 401;
    val admin = scripts.wallet("deployer");
    assert (admin.address == parseAddress("EQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVA0C7")) throw 401;
    val market = MarketplaceV2 { address: parseAddress("EQC9chsygXr4YaiUPxBns3uvdBY1lP4eB0Zmp-IYHSaM-B8H") };
    val escrow = NFTEscrowV2 { address: parseAddress("EQBct_bRwO4FW5ZDLuDoxvWMqjG95fxG-LAzkPI_tDqZvIms") };
    assert (market.ownerV2() == admin.address && escrow.owner() == admin.address && market.escrowConfiguredV2() && market.escrowV2() == escrow.address && escrow.marketplace() == market.address) throw 401;
    assert (net.runGetMethod<int32>(parseAddress("EQBvoIfWSPGFbISEmxNjjm6qANKi__DyQLsleSfYnnTwiMfI"), "verifierNetwork") == -239) throw 401;
    val desk = parseCellFromHex("b5ee9c72010101010023000842022498bd63f3e9cc2c20c79abe58899a4816ea156855b8d4fcd47cda4bae9e911a");
    val mint = parseCellFromHex("b5ee9c720101010100230008420291d9e2ac169fc785ce00de0a81af27622b9b7d1764415c775e7e50c03ce98aa2");
    assert (desk.hash() == 0x8b711e6809672c0335dc61d1da1dcc4059c973248af707bd586245085ea70b32 && mint.hash() == 0x30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251) throw 402;
    val deskCollection = parseAddress("0:4c71f300665314af55b75fc91d130ddf24c5006961f8f9772613947945f14863");
    val mintCollection = parseAddress("0:035d180aa6918b9f3d9756dea7d599cb908290e18fee14cd4b0788dc2b60ced7");
    preflightGift(deskCollection, desk, parseAddress("0:ca0cfd519f763102b5bec9d9e3af43592ea362fb773fa319ea09c4f162c171e0"), 58002808596293429813852445390486946707098687748635984871519305117335532662285);
    preflightGift(mintCollection, mint, parseAddress("0:987acd6ac33180a35488ef924658c832ea5804294ea3bff55a33b171244dd0ac"), 114897799376610330773365133023867860304942222743802619477429225476603721564700);
    println("Both Mainnet gift reference items passed preflight; submitting administrator transactions.");
    configureGift(escrow, admin.address, deskCollection, desk);
    configureGift(escrow, admin.address, mintCollection, mint);
    println("S09 gift configuration messages submitted; verify persisted collection settings before enabling listings.");
}
