// Offline build identity only: never load a wallet or broadcast.
import "@acton/build"
import "@acton/io"

fun main() {
    println("CHANNEL_V2_BUILD_CODE_HASH: {}", build("ChannelEscrowV2").hash());
}
