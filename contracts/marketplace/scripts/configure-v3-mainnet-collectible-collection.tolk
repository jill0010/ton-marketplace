// One generic administrator action for an already reviewed official collection.
// Never invoked by customer flows or CI. No deployment, purchase or NFT transfer.
import "@acton/env"
import "@acton/fmt"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@wrappers/MarketplaceV2.gen"
import "@wrappers/NFTEscrowV2.gen"

fun main() {
    assert (env<bool>("V3_COLLECTION_BATCH_CONFIRMED") ?? false) throw 401;
    val admin = scripts.wallet("deployer");
    val market = MarketplaceV2 { address: parseAddress("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg") };
    val escrow = NFTEscrowV2 { address: parseAddress("EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC") };
    assert (admin.address == parseAddress("EQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVA0C7")) throw 401;
    assert (market.ownerV2() == admin.address && escrow.owner() == admin.address && market.escrowConfiguredV2() && market.escrowV2() == escrow.address && escrow.marketplace() == market.address) throw 401;
    assert (net.runGetMethod<int32>(parseAddress("EQDIO-y0M_WIC8khSjazG_6-F3nl8frIdSyduzcZtXk6R3Eh"), "verifierNetwork") == -239) throw 401;
    val collection = env<address>("V3_COLLECTION_ADDRESS")!;
    val item = env<address>("V3_COLLECTION_REFERENCE")!;
    val index = env<int>("V3_COLLECTION_REFERENCE_INDEX")!;
    val kind = env<int>("V3_COLLECTION_KIND")!;
    val step = env<int>("V3_COLLECTION_STEP")!;
    val code = parseCellFromHex(env<string>("V3_COLLECTION_CODE_HEX")!);
    assert (index >= 0) throw 402;
    assert (step == 1 || step == 2 || step == 3) throw 402;
    assert ((kind == 2 && collection == parseAddress("0:0e41dc1dc3c9067ed24248580e12b3359818d83dee0304fabcf80845eafafdb2") && code.hash() == 0x5b092991650fbc48b3288b08acc7677b22e4c25d48458c56d2a17f23e806b6b4)
        || (kind == 3 && (code.hash() == 0x8b711e6809672c0335dc61d1da1dcc4059c973248af707bd586245085ea70b32 || code.hash() == 0x30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251))) throw 402;
    val data = net.runGetMethod<tuple>(item, "get_nft_data");
    assert ((data.get(0) as int) == -1 && (data.get(1) as int) == index && (data.get(2) as address) == collection) throw 402;
    val cfg = beginCell().storeUint(index, 256).storeAddress(collection).endCell();
    val init: ContractState = { code: code, data: beginCell().storeRef(cfg).storeUint(0, 1).endCell() };
    assert (AutoDeployAddress { workchain: 0, stateInit: init }.calculateAddress() == item) throw 402;
    if (step == 1) {
        val tx = escrow.sendSetCollectionStatusV2(admin.address, collection, 2, { value: grams("0.05") });
        tx.waitForTrace();
    } else if (step == 2) {
        val tx = escrow.sendSetCollectionItemCodeV2(admin.address, collection, kind as uint8, code, { value: grams("0.05") });
        tx.waitForTrace();
    } else {
        val tx = escrow.sendSetCollectionStatusV2(admin.address, collection, 1, { value: grams("0.05") });
        tx.waitForTrace();
    }
    println("Configuration step submitted; independent storage confirmation required.");
}
