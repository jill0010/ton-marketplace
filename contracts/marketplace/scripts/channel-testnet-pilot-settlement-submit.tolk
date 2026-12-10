// A single already-funded real-channel TESTNET pilot only.
// No key handling here. The configured deployer wallet must be the pinned
// pilot seller. Always invoke with Acton --net testnet.
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/ChannelEscrow"

fun main() {
    assert ((env<bool>("CHANNEL_REAL_SETTLEMENT_APPROVED") ?? false)) throw 851;
    assert ((env<int>("CHANNEL_REAL_NETWORK") ?? 0) == -3) throw 851;
    val vault = address("0:6a8ce8060aaaab5ca06a260bf90a46fe2ed614b3d546c358445c7a7166beb7de");
    val seller = address("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu");
    val buyer = address("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0");
    val body = env<cell>("CHANNEL_REAL_SETTLEMENT_BODY");
    val expected = env<int>("CHANNEL_REAL_SETTLEMENT_HASH");
    val expiry = env<int>("CHANNEL_REAL_SETTLEMENT_EXPIRY");
    val evidence = env<int>("CHANNEL_REAL_EVIDENCE_HASH");
    assert (body != null && expected != null && expiry != null && evidence != null) throw 851;
    val msg = ResolveChannelEscrow.fromCell(body!);
    val d = ChannelEscrowDecision.fromCell(msg.statement);
    assert (msg.statement.hash() == expected! && d.domain == 0x43484431 &&
            d.networkGlobalId == -3 && d.vault == vault && d.orderId == 0x3910f03d511c48f5bfb4ba430ab3c760 &&
            d.evidenceHash == evidence! && d.evidenceHash != 0 &&
            d.outcome == 1 && d.costs == 0 && d.expiresAt == expiry!) throw 852;
    assert (net.runGetMethod<uint8>(vault,"channelEscrowStatus") == 1) throw 853;
    assert (net.runGetMethod<uint64>(vault,"channelEscrowFundedAt") == 1796916978) throw 853;
    assert (net.runGetMethod<uint256>(vault,"channelEscrowDecisionHash") == 0) throw 853;
    val terms = net.runGetMethod<ChannelEscrowTerms>(vault,"channelEscrowTerms");
    val parties = net.runGetMethod<ChannelEscrowParties>(vault,"channelEscrowParties");
    assert (terms.orderId == 0x3910f03d511c48f5bfb4ba430ab3c760 && terms.price == grams("0.01") &&
            terms.reserve == grams("0.2") && terms.feeBps == 0 &&
            terms.networkGlobalId == -3 && terms.payUntil == 1796917240 &&
            parties.buyer == buyer && parties.seller == seller && parties.treasury == buyer) throw 853;
    val wallet = scripts.wallet("deployer");
    assert (wallet.address == seller) throw 854;
    val response = net.send(wallet.address,createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.12"), dest:vault, body:body!,
    }));
    response.waitForTrace();
    assert (net.runGetMethod<uint8>(vault,"channelEscrowStatus") == 2) throw 855;
    assert (net.runGetMethod<uint256>(vault,"channelEscrowDecisionHash") == expected!) throw 855;
    println("CHANNEL_REAL_SETTLEMENT_DISPATCH_OBSERVED: true");
}
