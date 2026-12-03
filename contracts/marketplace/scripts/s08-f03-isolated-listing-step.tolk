// S08 F03-01 isolated 3/3 Treasury-owned NFT listing, one bounded TESTNET step.
// Separate dispatch is required for EACH operation. No automatic retry or mainnet.
import "@acton/env"
import "@acton/fmt"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/types"
import "@wrappers/MarketplaceV2.gen"
import "@wrappers/NFTEscrowV2.gen"

fun main() {
    // Reject immediately before wallet access. Refuse unscoped launches.
    assert (env<bool>("F03_LISTING_APPROVED") ?? false) throw 975;
    assert ((env<int>("V3_F03_NETWORK_GLOBAL_ID") ?? 0) == -3) throw 975;
    assert ((env<int>("V3_F03_RUN_ATTEMPT") ?? 0) == 1) throw 975;
    assert ((env<int>("V3_F03_RUN_ID") ?? 0) > 0) throw 975;
    val step = env<int>("F03_LISTING_STEP");
    assert (step != null && step! >= 1 && step! <= 5) throw 975;

    val marketplace = MarketplaceV2 { address: parseAddress("kQApSDsr0m55aTbGTRWDrNyRo28wgJXIR0zrfwtM37ZpPmwh") };
    val escrow = NFTEscrowV2 { address: parseAddress("kQBnXsrNRlsH_Xw3Je3Ie88vYBsdqERHvhcB1FfvaYpSfucB") };
    val deployer = parseAddress("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu");
    val treasury = parseAddress("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0");
    val nft = parseAddress("0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764");
    val collection = parseAddress("0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc");
    val code = parseCellFromHex("b5ee9c720101010100230008420291d9e2ac169fc785ce00de0a81af27622b9b7d1764415c775e7e50c03ce98aa2");

    // Verify all immutable identities and collection item code before any funds.
    // These getters cannot prove the collection status; do not auto-authorize.
    assert (marketplace.nextQueryIdV2() == (step! == 5 ? 20261204 : 20261203)) throw 978;
    assert (net.runGetMethod<int32>(parseAddress("kQDS3Not6OhBDHSQzHM6K547tqxc-LYV94f5gwo0wAHDGV1-"), "verifierNetwork") == -3) throw 977;
    assert (net.runGetMethod<uint32>(parseAddress("kQDS3Not6OhBDHSQzHM6K547tqxc-LYV94f5gwo0wAHDGV1-"), "verifierEpoch") == 1) throw 977;

    val admin = scripts.wallet("deployer");
    assert (admin.address == deployer) throw 976;
    assert (marketplace.ownerV2() == deployer && escrow.owner() == deployer) throw 976;
    assert (marketplace.escrowConfiguredV2() && marketplace.escrowV2() == escrow.address) throw 977;
    assert (escrow.marketplace() == marketplace.address) throw 977;
    assert (marketplace.treasuryConfiguredV2() && marketplace.treasuryV2() == treasury) throw 977;
    assert (net.runGetMethod<bool>(marketplace.address, "marketplaceReserveCoordinatorConfiguredV3")) throw 977;
    assert (net.runGetMethod<address>(marketplace.address, "marketplaceReserveCoordinatorV3") == parseAddress("kQA4ZEuhof8xwRHmFELdZrWun_a1pAVJot0pScHNaPaL9K2h")) throw 977;
    assert (net.runGetMethod<address>(parseAddress("kQA4ZEuhof8xwRHmFELdZrWun_a1pAVJot0pScHNaPaL9K2h"), "reserveCoordinatorVerifierV3") == parseAddress("kQDS3Not6OhBDHSQzHM6K547tqxc-LYV94f5gwo0wAHDGV1-")) throw 977;
    assert (net.runGetMethod<uint8>(parseAddress("kQDS3Not6OhBDHSQzHM6K547tqxc-LYV94f5gwo0wAHDGV1-"), "verifierThreshold") == 3) throw 977;
    assert (marketplace.nextProductIdV2() == (step! == 5 ? 2 : 1)) throw 978;
    assert (net.runGetMethod<uint64>(marketplace.address, "nextOrderIdV3") == 1) throw 978;
    val data = net.runGetMethod<tuple>(nft, "get_nft_data");
    assert ((data.get(0) as int) == -1 && (data.get(1) as int) == 1) throw 978;
    assert ((data.get(2) as address) == collection && (data.get(3) as address) == deployer) throw 978;
    if (step! == 5) {
        assert (env<bool>("F03_NFT_TRANSFER_APPROVED") ?? false) throw 981;
        assert (marketplace.assetProductIdV2(nft)!! == 1 && escrow.assetEscrowIdV2(nft)!! == 1) throw 978;
        assert (marketplace.productStatusV2(1)!! == 1 && marketplace.productEscrowIdV2(1)!! == 0) throw 978;
        assert (marketplace.productQueryIdV2(1)!! == 20261203 && escrow.escrowIdForQueryV2(20261203) == 1) throw 978;
    } else {
        assert (marketplace.assetProductIdV2(nft) == null && escrow.assetEscrowIdV2(nft) == null) throw 978;
    }
    assert (code.hash() == 0x30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251) throw 979;

    if (step! <= 3) {
        // Configure the collection independently. The operator must reconcile each
        // receipt before authorizing a later step.
        if (step! == 1) {
            val tx = escrow.sendSetCollectionStatusV2(deployer, collection, 2, { value: grams("0.05") });
            tx.waitForTrace();
        } else if (step! == 2) {
            val tx = escrow.sendSetCollectionItemCodeV2(deployer, collection, 3, code, { value: grams("0.05") });
            tx.waitForTrace();
        } else {
            val tx = escrow.sendSetCollectionStatusV2(deployer, collection, 1, { value: grams("0.05") });
            tx.waitForTrace();
        }
    } else {
        // Publishing and transferring require Treasury's independent signing key.
        // Existing NFT belongs to Deployer; reuse it without extra transfers.
        val seller = admin;
        assert (seller.address == deployer && seller.address != treasury) throw 976;
        val queryId = 20261203;
        assert (queryId == 20261203) throw 978;
        if (step! == 4) {
            val tx = marketplace.sendPublishProductV2(
                seller.address, 1, queryId, nft, collection, 1, 3,
                grams("0.01"), { value: grams("0.2") },
            );
            tx.waitForTrace();
        } else {
            // Dedicated stage 5 requires independent authorization and live reservation proof.
            val payload = beginCell().storeUint(1, 1)
                .storeRef(beginCell().storeUint(0x53564950, 32).storeUint(queryId, 64).endCell()).endCell();
            val transfer = createMessage({
                bounce: true, value: grams("0.2"), dest: nft,
                body: NftTransfer {
                    queryId, newOwner: escrow.address, responseDestination: seller.address,
                    customPayload: null, forwardAmount: grams("0.05"), forwardPayload: payload.beginParse(),
                },
            });
            val deposited = net.send(seller.address, transfer);
            deposited.waitForTrace();
        }
    }
    println("F03_ISOLATED_SINGLE_STEP_SUBMITTED: {}", step!);
    println("F03_ISOLATED_NO_AUTOMATIC_RETRY: true");
}
