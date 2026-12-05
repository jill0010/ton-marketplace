// Configure only the official Telegram username collection, using a pinned reference item.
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
fun preflightUsername(collection: address, code: cell, item: address, index: uint256) {
    val data = net.runGetMethod<tuple>(item, "get_nft_data");
    assert ((data.get(0) as int) == -1 && (data.get(1) as int) == index && (data.get(2) as address) == collection) throw 402;
    val cfg = beginCell().storeUint(index, 256).storeAddress(collection).endCell();
    val state: ContractState = { code: code, data: beginCell().storeRef(cfg).storeUint(0, 1).endCell() };
    assert (AutoDeployAddress { workchain: 0, stateInit: state }.calculateAddress() == item) throw 402;
}

fun configureUsername(escrow: NFTEscrowV2, admin: address, collection: address, code: cell) {
    // Escrow requires: paused collection -> registered code -> enabled collection.
    // Wait for each full on-chain trace, not only the wallet external transaction.
    val paused = escrow.sendSetCollectionStatusV2(admin, collection, 2, { value: grams("0.05") });
    paused.waitForTrace();
    val configured = escrow.sendSetCollectionItemCodeV2(admin, collection, 1, code, { value: grams("0.05") });
    configured.waitForTrace();
    val enabled = escrow.sendSetCollectionStatusV2(admin, collection, 1, { value: grams("0.05") });
    enabled.waitForTrace();
    println("Collection configuration submitted: {}", collection);
}

fun main() {
    assert (env<bool>("V3_MAINNET_COLLECTION_CONFIG_APPROVED") ?? false) throw 401;
    // Explicit interactive Mainnet approval is mandatory; no testnet replay.
    assert (env<bool>("V3_MAINNET_USERNAME_ADMIN_WALLET_CONFIRMED") ?? false) throw 401;
    val admin = scripts.wallet("deployer");
    assert (admin.address == parseAddress("EQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVA0C7")) throw 401;
    val market = MarketplaceV2 { address: parseAddress("EQCHjJeq3pV4awBXTx7eo7NxZktxybT4Gz3UkDI37Ta-QL-v") };
    val escrow = NFTEscrowV2 { address: parseAddress("EQCH1C23MbPRF4rWq5UG2ZoJsIBVF_fs4ULil_SxRcLPUgJx") };
    assert (market.ownerV2() == admin.address && escrow.owner() == admin.address && market.escrowConfiguredV2() && market.escrowV2() == escrow.address && escrow.marketplace() == market.address) throw 401;
    assert (net.runGetMethod<int32>(parseAddress("EQAU97H2T41G3ArAk2riKfTr_JkLEaj0WIjyjpOgowmaI3IK"), "verifierNetwork") == -239) throw 401;
    val code = parseCellFromHex(env<string>("V3_MAINNET_USERNAME_ITEM_CODE_HEX") ?? "");
    assert (code.hash() == 0xa7a2616a4d639a076c2f67e7cce0423fd2a1c2ee550ad651c1eda16ee13bcaca) throw 402;
    val collection = parseAddress("0:80d78a35f955a14b679faa887ff4cd5bfc0f43b4a4eea2a7e6927f3701b273c2");
    preflightUsername(collection, code, parseAddress("0:9a01b92584248000031a91c5d8ea606328b0a59dbfe4c3df3068af18806627be"), 7624462005888215596);
    println("Official username reference item passed preflight.");
    configureUsername(escrow, admin.address, collection, code);
    println("Verify persisted collection settings before enabling listings.");
}
