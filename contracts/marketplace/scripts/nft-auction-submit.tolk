// Explicit private TESTNET pilot only. Invoked by the gated executor with
// --net testnet. Network label is not a runtime chain identity check.
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/NFTAuctionV1"

fun main() {
    if (!(env<bool>("AUCTION_EXEC_APPROVED") ?? false)) {
        println("AUCTION_EXEC_DISABLED: true");
        return;
    }
    assert ((env<int>("AUCTION_EXEC_NETWORK") ?? 0) == -3) throw 940;
    val a = env<address>("AUCTION_EXEC_AUCTION");
    val sponsor = env<address>("AUCTION_EXEC_SPONSOR");
    val id = env<int>("AUCTION_EXEC_ID");
    val bid = env<int>("AUCTION_EXEC_BID");
    val kind = env<int>("AUCTION_EXEC_KIND");
    val body = env<cell>("AUCTION_EXEC_BODY");
    val hash = env<int>("AUCTION_EXEC_BODY_HASH");
    assert (a != null && sponsor != null && id != null && bid != null && bid! > 0 && kind != null && body != null && hash != null) throw 940;
    assert (body!.hash() == hash!) throw 941;
    val terms = net.runGetMethod<AuctionTerms>(a!, "auctionTerms");
    assert (terms.auctionId == id! && terms.feeBps == 0 && terms.reserve == grams("0.2")) throw 941;
    assert (!net.runGetMethod<bool>(a!, "auctionQuarantined")) throw 941;
    val state = net.runGetMethod<uint8>(a!, "auctionState");
    val leading = net.runGetMethod<uint64>(a!, "auctionLeading");
    var amount = grams("0.2");
    if (kind! == 1) {
        val msg = AuctionDispatchRefund.fromCell(body!);
        assert (msg.bidId == bid! && leading != bid! && net.runGetMethod<uint8>(a!, "auctionBidStatus", [bid!]) == 1) throw 942;
        amount = grams("0.1");
    } else if (kind! == 2) {
        assert (body!.hash() == AuctionFinalize {}.toCell().hash() && leading == bid! && (state == 2 || state == 3) && !net.runGetMethod<bool>(a!, "auctionPaused")) throw 942;
    } else {
        assert (kind! == 3 && leading == bid! && state == 5 && !net.runGetMethod<bool>(a!, "auctionPaused")) throw 942;
        val m = AuctionResolve.fromCell(body!);
        val d = AuctionSettlementDecision.fromCell(m.statement);
        assert (d.domain == 0x41555331 && d.networkGlobalId == -3 && d.auction == a! && d.auctionId == id! && d.bidId == bid! && d.costs == 0 && d.evidenceHash != 0) throw 942;
    }
    val wallet = scripts.wallet("freegment-auction-testnet-sponsor");
    assert (wallet.address == sponsor!) throw 943;
    if (env<bool>("AUCTION_EXEC_CHECK_ONLY") ?? true) {
        println("AUCTION_TESTNET_PREFLIGHT: true");
        return;
    }
    val response = net.send(wallet.address, createMessage({bounce: BounceMode.RichBounce, value: amount, dest: a!, body: body!}));
    response.waitForTrace();
    println("AUCTION_TESTNET_SUBMISSION_OBSERVED: true");
}
