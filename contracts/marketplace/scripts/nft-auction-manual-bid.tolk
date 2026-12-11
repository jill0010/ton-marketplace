// Manual Testnet wallet confirmation. Offline invocation only compiles/checks.
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/NFTAuctionV1"
import "@contracts/MockNFTItem"

fun main() {
    if (!(env<bool>("AUCTION_MANUAL_APPROVED") ?? false)) {
        println("AUCTION_MANUAL_DISABLED: true");
        return;
    }
    assert ((env<int>("AUCTION_MANUAL_NETWORK") ?? 0) == -3) throw 970;
    val kind = env<int>("AUCTION_MANUAL_KIND")!;
    val a = env<address>("AUCTION_MANUAL_AUCTION")!;
    val nft = env<address>("AUCTION_MANUAL_NFT")!;
    val seller = env<address>("AUCTION_MANUAL_SELLER")!;
    val manager = env<address>("AUCTION_MANUAL_MANAGER")!;
    val buyerA = env<address>("AUCTION_MANUAL_BUYER_A")!;
    val buyerB = env<address>("AUCTION_MANUAL_BUYER_B")!;
    val actor = env<address>("AUCTION_MANUAL_ACTOR")!;
    val id = env<int>("AUCTION_MANUAL_ID")!;
    val p = net.runGetMethod<AuctionParties>(a, "auctionParties");
    val t = net.runGetMethod<AuctionTerms>(a, "auctionTerms");
    assert (p.seller == seller && p.manager == manager && p.nft == nft && t.auctionId == id &&
        t.feeBps == 0 && t.opening == grams("0.5") && t.buyNow == grams("1") && t.reserve == grams("0.2")) throw 971;
    assert (!net.runGetMethod<bool>(a,"auctionQuarantined") && net.runGetMethod<address>(nft,"owner") == a) throw 972;
    val state = net.runGetMethod<uint8>(a,"auctionState");
    val paused = net.runGetMethod<bool>(a,"auctionPaused");
    val leading = net.runGetMethod<uint64>(a,"auctionLeading");
    val locked = net.runGetMethod<coins>(a,"auctionLocked");
    var body: cell = AuctionSetPaused {paused:false}.toCell();
    var value = grams("0.05");
    if (kind == 1) {
        assert (actor == manager && state == 1 && paused && leading == 0 && locked == 0) throw 973;
    } else if (kind == 2) {
        assert (actor == buyerA && state == 1 && !paused && leading == 0 && locked == 0) throw 973;
        body = AuctionPlaceBid {bidId:1,principal:grams("0.5"),buyNow:false}.toCell();
        value = grams("0.7");
    } else if (kind == 3) {
        assert (kind == 3 && actor == buyerB && state == 2 && !paused && leading == 1 && locked == grams("0.7") &&
            net.runGetMethod<uint8>(a,"auctionBidStatus",[1]) == 0 && net.runGetMethod<coins>(a,"auctionNextMinimum") <= grams("0.6")) throw 973;
        body = AuctionPlaceBid {bidId:2,principal:grams("0.6"),buyNow:false}.toCell();
        value = grams("0.8");
    } else {
        assert (kind == 4 && actor == buyerA && state == 2 && !paused && leading == 2 && locked == grams("0.8") &&
            net.runGetMethod<uint8>(a,"auctionBidStatus",[1]) == 2 && net.runGetMethod<uint8>(a,"auctionBidStatus",[2]) == 0) throw 973;
        body = AuctionPlaceBid {bidId:3,principal:grams("1"),buyNow:true}.toCell();
        value = grams("1.2");
    }
    val w = scripts.wallet("deployer");
    assert (w.address == actor) throw 974;
    val r = net.send(w.address,createMessage({bounce:BounceMode.RichBounce,value,dest:a,body}));
    r.waitForTrace();
    println("AUCTION_MANUAL_SUBMISSION_OBSERVED: true");
}
