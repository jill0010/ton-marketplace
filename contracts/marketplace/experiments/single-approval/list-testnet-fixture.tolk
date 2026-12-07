// V4 isolated testnet fixture. Only one seller NFT transfer per invocation.
// Do not use on Mainnet; caller must independently verify deployed code hashes,
// account identities and the selected disposable fixture before approval.
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/types"
import "@wrappers/MarketplaceV2.gen"
import "@wrappers/NFTEscrowV2.gen"

fun main() {
    assert (env<bool>("V4_TESTNET_LISTING_APPROVED") ?? false) throw 975;
    assert ((env<int>("V4_F03_NETWORK_GLOBAL_ID") ?? 0) == -3) throw 975;
    val marketAddress = env<address>("V4_PINNED_MARKETPLACE_ADDRESS");
    val escrowAddress = env<address>("V4_PINNED_ESCROW_ADDRESS");
    val verifier = env<address>("V4_PINNED_VERIFIER_ADDRESS");
    val coordinator = env<address>("V4_PINNED_COORDINATOR_ADDRESS");
    val expectedSeller = env<address>("V4_TESTNET_SELLER_ADDRESS");
    val nft = env<address>("V4_TESTNET_FIXTURE_NFT");
    val collection = env<address>("V4_TESTNET_FIXTURE_COLLECTION");
    val index = env<int>("V4_TESTNET_FIXTURE_INDEX");
    assert (marketAddress != null && escrowAddress != null && verifier != null && coordinator != null && expectedSeller != null && nft != null && collection != null && index != null && index! >= 0) throw 976;
    val marketplace = MarketplaceV2 {address: marketAddress!};
    val escrow = NFTEscrowV2 {address: escrowAddress!};
    assert (marketplace.ownerV2() == escrow.owner() && marketplace.escrowConfiguredV2() && marketplace.escrowV2() == escrow.address && escrow.marketplace() == marketplace.address) throw 977;
    assert (marketplace.treasuryConfiguredV2()) throw 977;
    assert (net.runGetMethod<bool>(marketplace.address, "marketplaceReserveCoordinatorConfiguredV3")) throw 977;
    assert (net.runGetMethod<address>(marketplace.address, "marketplaceReserveCoordinatorV3") == coordinator!) throw 977;
    assert (net.runGetMethod<address>(coordinator!, "reserveCoordinatorVerifierV3") == verifier!) throw 977;
    assert (net.runGetMethod<int32>(verifier!, "verifierNetwork") == -3 && net.runGetMethod<uint8>(verifier!, "verifierThreshold") == 3) throw 977;
    val code = parseCellFromHex("b5ee9c720101010100230008420291d9e2ac169fc785ce00de0a81af27622b9b7d1764415c775e7e50c03ce98aa2");
    assert (code.hash() == 0x30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251) throw 979;
    val cfg = beginCell().storeUint(index!, 256).storeAddress(collection!).endCell();
    val state: ContractState = {code, data: beginCell().storeRef(cfg).storeUint(0, 1).endCell()};
    assert (AutoDeployAddress {workchain: 0, stateInit: state}.calculateAddress() == nft!) throw 979;
    assert (net.runGetMethod<bool>(escrow.address, "singleApprovalCollectionReadyV4", [collection!, 3, code.hash()])) throw 979;
    val before = net.runGetMethod<tuple>(nft!, "get_nft_data");
    assert ((before.get(0) as int) == -1 && (before.get(1) as int) == index! && (before.get(2) as address) == collection! && (before.get(3) as address) == expectedSeller!) throw 978;
    assert (marketplace.assetProductIdV2(nft!) == null && escrow.assetEscrowIdV2(nft!) == null) throw 978;
    val seller = scripts.wallet("seller");
    assert (seller.address == expectedSeller!) throw 976;
    val queryId = env<int>("V4_TESTNET_TRANSFER_QUERY");
    assert (queryId != null && queryId! > 0 && queryId! < 9223372036854775807) throw 978;
    val payload = beginCell().storeUint(1, 1).storeRef(SingleApprovalPayloadV4 {
        collection: collection!, itemIndex: index! as uint256, kind: 3, price: grams("0.01"),
    }.toCell()).endCell();
    val sent = net.send(seller.address, createMessage({
        bounce: true, value: grams("0.4"), dest: nft!,
        body: NftTransfer {
            queryId: queryId! as uint64, newOwner: escrow.address, responseDestination: seller.address,
            customPayload: null, forwardAmount: grams("0.25"), forwardPayload: payload.beginParse(),
        },
    }));
    sent.waitForTrace();
    val productId = marketplace.assetProductIdV2(nft!);
    val escrowId = escrow.assetEscrowIdV2(nft!);
    assert (productId != null && escrowId != null) throw 980;
    val product = marketplace.productV2(productId!)!!;
    val record = escrow.escrowRecordV2(escrowId!)!!;
    val after = net.runGetMethod<tuple>(nft!, "get_nft_data");
    assert (product.status == 2 && product.escrowId == escrowId! && product.seller == seller.address && product.nftItem == nft! && product.price == grams("0.01")) throw 980;
    assert (record.status == 1 && record.productId == productId! && record.queryId == product.queryId && record.seller == seller.address && record.nftItem == nft!) throw 980;
    assert ((after.get(3) as address) == escrow.address) throw 980;
    println("V4_TESTNET_SINGLE_TRANSFER_CONFIRMED: {}", productId!);
    println("V4_TESTNET_ESCROW_ID: {}", escrowId!);
    println("V4_TESTNET_MAINNET_RELEASE: NO_GO");
}
