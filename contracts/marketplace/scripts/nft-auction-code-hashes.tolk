// Offline code hash evidence only; do not invoke with a network.
import "@acton/build"
import "@acton/io"
fun main() {
    println("AUCTION_BUILD_CODE_HASH: {}", build("NFTAuctionV1").hash());
    println("AUCTION_FIXTURE_CODE_HASH: {}", build("MockNFTItem").hash());
}
