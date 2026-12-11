// New explicitly approved private Testnet orders only.
// No key handling here. The configured sponsor wallet must match the order approval. Always invoke with Acton --net testnet.
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/ChannelEscrow"

fun main() {
    assert ((env<bool>("CHANNEL_AUTO_SETTLEMENT_APPROVED") ?? false)) throw 851;
    assert ((env<int>("CHANNEL_AUTO_NETWORK") ?? 0) == -3) throw 851;
    val vault = env<address>("CHANNEL_AUTO_VAULT");
    val seller = env<address>("CHANNEL_AUTO_SELLER");
    val buyer = env<address>("CHANNEL_AUTO_BUYER");
    val sponsor = env<address>("CHANNEL_AUTO_SPONSOR");
    val order = env<int>("CHANNEL_AUTO_ORDER");
    val fundedAt = env<int>("CHANNEL_AUTO_FUNDED_AT");
    val payUntil = env<int>("CHANNEL_AUTO_PAY_UNTIL");
    val price = env<int>("CHANNEL_AUTO_PRICE");
    val recipient = env<int>("CHANNEL_AUTO_RECIPIENT");
    assert (vault != null && seller != null && buyer != null && sponsor != null && order != null && fundedAt != null && payUntil != null && price != null && recipient != null) throw 851;
    assert (order! != 0x3910f03d511c48f5bfb4ba430ab3c760 && order! != 48514785071 && order! > 0 && price! > 0 && price! <= grams("1") && seller! != buyer!) throw 852;
    val outcome = env<int>("CHANNEL_AUTO_OUTCOME") ?? 1;
    assert (outcome == 1 || outcome == 2) throw 852;
    val body = env<cell>("CHANNEL_AUTO_SETTLEMENT_BODY");
    val expected = env<int>("CHANNEL_AUTO_SETTLEMENT_HASH");
    val expiry = env<int>("CHANNEL_AUTO_SETTLEMENT_EXPIRY");
    val evidence = env<int>("CHANNEL_AUTO_EVIDENCE_HASH");
    assert (body != null && expected != null && expiry != null && evidence != null) throw 851;
    val msg = ResolveChannelEscrow.fromCell(body!);
    val d = ChannelEscrowDecision.fromCell(msg.statement);
    assert (msg.statement.hash() == expected! && d.domain == 0x43484431 &&
            d.networkGlobalId == -3 && d.vault == vault! && d.orderId == order! &&
            d.evidenceHash == evidence! && d.evidenceHash != 0 &&
            d.outcome == outcome && d.costs == 0 && d.expiresAt == expiry!) throw 852;
    assert (net.runGetMethod<uint8>(vault!,"channelEscrowStatus") == 1) throw 853;
    assert (net.runGetMethod<uint64>(vault!,"channelEscrowFundedAt") == fundedAt!) throw 853;
    assert (net.runGetMethod<uint256>(vault!,"channelEscrowDecisionHash") == 0) throw 853;
    val terms = net.runGetMethod<ChannelEscrowTerms>(vault!,"channelEscrowTerms");
    val parties = net.runGetMethod<ChannelEscrowParties>(vault!,"channelEscrowParties");
    assert (terms.orderId == order! && terms.price == price! && terms.recipientCommitment == recipient! &&
            terms.reserve == grams("0.2") && terms.feeBps == 0 &&
            terms.networkGlobalId == -3 && terms.payUntil == payUntil! &&
            parties.buyer == buyer! && parties.seller == seller! && parties.treasury == address("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0")) throw 853;
    val wallet = scripts.wallet("channel-testnet-sponsor");
    assert (wallet.address == sponsor!) throw 854;
    if (env<bool>("CHANNEL_AUTO_CHECK_ONLY") ?? true) {
        println("CHANNEL_AUTO_PREFLIGHT: true");
        return;
    }
    val response = net.send(wallet.address,createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.12"), dest:vault!, body:body!,
    }));
    response.waitForTrace();
    assert (net.runGetMethod<uint8>(vault!,"channelEscrowStatus") == (outcome == 2 ? 3 : 2)) throw 855;
    assert (net.runGetMethod<uint256>(vault!,"channelEscrowDecisionHash") == expected!) throw 855;
    println("CHANNEL_AUTO_SETTLEMENT_DISPATCH_OBSERVED: true");
}
