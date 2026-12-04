import "@acton/build"
import "@acton/env"
import "@acton/io"
import "@acton/fmt"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/types"
import "@wrappers/MarketplaceV2.gen"
import "@wrappers/NFTEscrowV2.gen"
import "list-testnet-nft-fixture"

fun main() {
    assert (env<bool>("F03_LISTING_APPROVED") ?? false) throw 975;
    assert ((env<int>("V3_F03_NETWORK_GLOBAL_ID") ?? 0) == -3) throw 975;
    val seller = scripts.wallet("treasury");
    val admin = scripts.wallet("deployer");
    assert (seller.address == parseAddress("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0")) throw 976;
    assert (admin.address == parseAddress("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu")) throw 976;
    val marketplace = MarketplaceV2 { address: parseAddress("kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM") };
    val escrow = NFTEscrowV2 { address: parseAddress("kQBg0r8DE-yw95FomzFnxyP43eZ8yw0Ju98hDzBK2Q6FWDXr") };
    val coordinator = parseAddress("kQAf8UiIUcRFbz785xPQKfThpwamSJ1UiMo_XuldhcJn3td4");
    val verifier = parseAddress("kQAeznSLiBrXnv96g1Lq1is9gF-6hwT2UPbDau8s1RD_fEny");
    assert (marketplace.escrowConfiguredV2() && marketplace.escrowV2() == escrow.address) throw 977;
    assert (marketplace.treasuryConfiguredV2() && marketplace.treasuryV2() == seller.address) throw 977;
    assert (net.runGetMethod<bool>(marketplace.address, "marketplaceReserveCoordinatorConfiguredV3")) throw 977;
    assert (net.runGetMethod<address>(marketplace.address, "marketplaceReserveCoordinatorV3") == coordinator) throw 977;
    assert (net.runGetMethod<address>(coordinator, "reserveCoordinatorVerifierV3") == verifier) throw 977;
    assert (net.runGetMethod<uint8>(verifier, "verifierThreshold") == 3) throw 977;
    assert (net.runGetMethod<int32>(verifier, "verifierNetwork") == -3) throw 977;
    assert (net.runGetMethod<uint32>(verifier, "verifierEpoch") == 1) throw 977;
    assert (marketplace.nextProductIdV2() == 1) throw 978;
    assert (net.runGetMethod<uint64>(marketplace.address, "nextOrderIdV3") == 1) throw 978;
    val nft = parseAddress("0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764");
    val data = net.runGetMethod<tuple>(nft, "get_nft_data");
    val collection = data.get(2) as address;
    assert ((data.get(0) as int) == -1 && (data.get(1) as int) == 1 && (data.get(3) as address) == seller.address) throw 978;
    assert (escrow.assetEscrowIdV2(nft) == null) throw 978;
    val code = parseCellFromHex("b5ee9c720101010100230008420291d9e2ac169fc785ce00de0a81af27622b9b7d1764415c775e7e50c03ce98aa2");
    val cfg = beginCell().storeUint(1, 256).storeAddress(collection).endCell();
    val state: ContractState = { code: code, data: beginCell().storeRef(cfg).storeUint(0, 1).endCell() };
    assert (AutoDeployAddress { workchain: 0, stateInit: state }.calculateAddress() == nft) throw 979;
    listTestFixture(marketplace, escrow, seller.address, nft, collection, admin.address, 1);
    println("F03_ISOLATED_LISTING_COMPLETE");
}
