// Configure only the verified Desk Calendar collection. Peppermint fixture is not official.
// No NFT transfer, purchase, deployment or settlement.
import "@acton/env"
import "@acton/fmt"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@wrappers/MarketplaceV2.gen"
import "@wrappers/NFTEscrowV2.gen"

// Validate the official reference item before initiating any wallet transaction.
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
    val market = MarketplaceV2 { address: parseAddress("EQCHjJeq3pV4awBXTx7eo7NxZktxybT4Gz3UkDI37Ta-QL-v") };
    val escrow = NFTEscrowV2 { address: parseAddress("EQCH1C23MbPRF4rWq5UG2ZoJsIBVF_fs4ULil_SxRcLPUgJx") };
    assert (market.ownerV2() == admin.address && escrow.owner() == admin.address && market.escrowConfiguredV2() && market.escrowV2() == escrow.address && escrow.marketplace() == market.address) throw 401;
    assert (net.runGetMethod<int32>(parseAddress("EQAU97H2T41G3ArAk2riKfTr_JkLEaj0WIjyjpOgowmaI3IK"), "verifierNetwork") == -239) throw 401;
    val desk = parseCellFromHex("b5ee9c72010101010023000842022498bd63f3e9cc2c20c79abe58899a4816ea156855b8d4fcd47cda4bae9e911a");
    assert (desk.hash() == 0x8b711e6809672c0335dc61d1da1dcc4059c973248af707bd586245085ea70b32) throw 402;
    val deskCollection = parseAddress("0:4c71f300665314af55b75fc91d130ddf24c5006961f8f9772613947945f14863");
    preflightGift(deskCollection, desk, parseAddress("0:ca0cfd519f763102b5bec9d9e3af43592ea362fb773fa319ea09c4f162c171e0"), 58002808596293429813852445390486946707098687748635984871519305117335532662285);
    println("Desk Calendar reference item passed preflight; submitting administrator transactions.");
    configureGift(escrow, admin.address, deskCollection, desk);
    println("S09 gift configuration messages submitted; verify persisted collection settings before enabling listings.");
}
