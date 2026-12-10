// A single already-funded SYNTHETIC TESTNET fixture only.
// No key handling here. The configured deployer wallet must be the pinned
// fixture seller. Always invoke with Acton --net testnet.
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/ChannelEscrow"

fun main() {
    assert ((env<bool>("CHANNEL_FIXTURE_SETTLEMENT_APPROVED") ?? false)) throw 851;
    assert ((env<int>("CHANNEL_FIXTURE_NETWORK") ?? 0) == -3) throw 851;
    val vault = address("0:1a9a05edf72cff648fc0ff863d5bed7823d6c9bd1a476ebe1c851e35c7044ef2");
    val seller = address("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu");
    val buyer = address("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0");
    val body = env<cell>("CHANNEL_FIXTURE_SETTLEMENT_BODY");
    val expected = env<int>("CHANNEL_FIXTURE_SETTLEMENT_HASH");
    val expiry = env<int>("CHANNEL_FIXTURE_SETTLEMENT_EXPIRY");
    assert (body != null && expected != null && expiry != null) throw 851;
    val msg = ResolveChannelEscrow.fromCell(body!);
    val d = ChannelEscrowDecision.fromCell(msg.statement);
    assert (msg.statement.hash() == expected! && d.domain == 0x43484431 &&
            d.networkGlobalId == -3 && d.vault == vault && d.orderId == 48514785071 &&
            d.evidenceHash == 0x7a7149a3e2c5599193751b4c9c004f54c4d9f1d84a9d515595959aed6c33fbaf &&
            d.outcome == 1 && d.costs == 0 && d.expiresAt == expiry!) throw 852;
    assert (net.runGetMethod<uint8>(vault,"channelEscrowStatus") == 1) throw 853;
    assert (net.runGetMethod<uint64>(vault,"channelEscrowFundedAt") == 1796895015) throw 853;
    assert (net.runGetMethod<uint256>(vault,"channelEscrowDecisionHash") == 0) throw 853;
    val terms = net.runGetMethod<ChannelEscrowTerms>(vault,"channelEscrowTerms");
    val parties = net.runGetMethod<ChannelEscrowParties>(vault,"channelEscrowParties");
    assert (terms.orderId == 48514785071 && terms.price == grams("0.01") &&
            terms.reserve == grams("0.2") && terms.feeBps == 0 &&
            terms.networkGlobalId == -3 && terms.payUntil == 1796895303 &&
            parties.buyer == buyer && parties.seller == seller && parties.treasury == buyer) throw 853;
    val wallet = scripts.wallet("deployer");
    assert (wallet.address == seller) throw 854;
    val response = net.send(wallet.address,createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.12"), dest:vault, body:body!,
    }));
    response.waitForTrace();
    assert (net.runGetMethod<uint8>(vault,"channelEscrowStatus") == 2) throw 855;
    assert (net.runGetMethod<uint256>(vault,"channelEscrowDecisionHash") == expected!) throw 855;
    println("CHANNEL_FIXTURE_SETTLEMENT_DISPATCH_OBSERVED: true");
}
