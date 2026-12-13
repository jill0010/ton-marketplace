// One manually confirmed synthetic NFT custody transfer on Testnet.
// Caller must use --net testnet --tonconnect. No automated execution.
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/NFTAuctionV1"
import "@contracts/MockNFTItem"
import "@contracts/types"

fun main() {
    assert ((env<int>("AUCTION_CUSTODY_NETWORK") ?? 0) == -3 && (env<bool>("AUCTION_CUSTODY_APPROVED") ?? false)) throw 960;
    val a = env<address>("AUCTION_CUSTODY_AUCTION")!;
    val nft = env<address>("AUCTION_CUSTODY_NFT")!;
    val seller = env<address>("AUCTION_CUSTODY_SELLER")!;
    val manager = env<address>("AUCTION_CUSTODY_MANAGER")!;
    val id = env<int>("AUCTION_CUSTODY_ID")!;
    val parties = net.runGetMethod<AuctionParties>(a, "auctionParties");
    val terms = net.runGetMethod<AuctionTerms>(a, "auctionTerms");
    assert (parties.seller == seller && parties.nft == nft && parties.manager == manager && terms.auctionId == id &&
        terms.opening == grams("0.5") && terms.buyNow == grams("1") && terms.feeBps == 0 && terms.reserve == grams("0.2")) throw 961;
    assert (net.runGetMethod<uint8>(a, "auctionState") == 0 && net.runGetMethod<bool>(a, "auctionPaused") &&
        !net.runGetMethod<bool>(a, "auctionQuarantined") && net.runGetMethod<uint64>(a, "auctionLeading") == 0 &&
        net.runGetMethod<address>(nft, "owner") == seller) throw 962;
    val wallet = scripts.wallet("deployer");
    assert (wallet.address == seller) throw 963;
    val body = NftTransfer {
        queryId: terms.auctionId, newOwner: a, responseDestination: seller, customPayload: null,
        forwardAmount: grams("0.01"), forwardPayload: beginCell().storeUint(0,1).endCell().beginParse()
    }.toCell();
    val response = net.send(wallet.address,createMessage({bounce:BounceMode.RichBounce,value:grams("0.1"),dest:nft,body}));
    response.waitForTrace();
    println("AUCTION_CUSTODY_SUBMISSION_OBSERVED: true");
}
