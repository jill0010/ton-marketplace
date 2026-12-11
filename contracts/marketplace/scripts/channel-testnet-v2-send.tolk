// A separately approved private V2 Testnet order; no automatic send.
import "@acton/build"
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/ChannelEscrowV2"

fun main() {
    assert ((env<int>("CHANNEL_V2_FUND_NETWORK") ?? 0) == -3) throw 861;
    val step = env<int>("CHANNEL_V2_FUND_STEP") ?? -1;
    assert (step >= 0 && step <= 2) throw 861;
    val buyer = env<address>("CHANNEL_V2_FUND_BUYER");
    val seller = env<address>("CHANNEL_V2_FUND_SELLER");
    val vault = env<address>("CHANNEL_V2_FUND_VAULT");
    val order = env<int>("CHANNEL_V2_FUND_ORDER");
    val expiry = env<int>("CHANNEL_V2_FUND_EXPIRY");
    val price = env<int>("CHANNEL_V2_FUND_PRICE");
    val codeHash = env<int>("CHANNEL_V2_FUND_CODE_HASH");
    val dataHash = env<int>("CHANNEL_V2_FUND_DATA_HASH");
    val bodyHash = env<int>("CHANNEL_V2_FUND_BODY_HASH");
    val recipient = env<int>("CHANNEL_V2_FUND_RECIPIENT");
    val data = env<cell>("CHANNEL_V2_FUND_DATA");
    assert (buyer != null && seller != null && vault != null && order != null && expiry != null && price != null && codeHash != null && dataHash != null && bodyHash != null && recipient != null && data != null) throw 862;
    assert (order! > 0 && order! != 0x3910f03d511c48f5bfb4ba430ab3c760 && order! != 0xc6748931ec334cfcb3f3d7f402fe973b && order! != 0x060589830d064c8aae443544d24748fd && order! != 48514785071 && price! > 0 && price! <= grams("1") && buyer! != seller!) throw 862;
    val s = ChannelEscrowV2Storage.fromCell(data!);
    val parties = s.parties.load();
    val terms = s.terms.load();
    val treasury = address("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0");
    assert (s.state == 0 && s.fundedAt == 0 && s.decisionHash == 0 &&
            terms.orderId == order! && terms.payUntil == expiry! && terms.networkGlobalId == -3 &&
            terms.price == price! && terms.reserve == grams("0.2") && terms.feeBps == 0 &&
            terms.recipientCommitment == recipient! && parties.buyer == buyer! && parties.seller == seller! && parties.treasury == treasury) throw 863;
    checkChannelV2Validators(s.validatorKeys);
    val code = build("ChannelEscrowV2");
    val funding = FundChannelEscrowV2 {orderId:terms.orderId}.toCell();
    assert (code.hash() == codeHash! && data!.hash() == dataHash! && funding.hash() == bodyHash!) throw 863;
    val init: ContractState = {code:code,data:data!};
    val dest = AutoDeployAddress {workchain:0,stateInit:init};
    assert (dest.calculateAddress() == vault!) throw 863;
    val sw = scripts.wallet("channel-v2-testnet-seller");
    val bw = scripts.wallet("channel-v2-testnet-buyer");
    assert (sw.address == seller! && bw.address == buyer!) throw 862;
    if (step == 0) {
        println("CHANNEL_V2_FUND_PREFLIGHT: true");
        return;
    }
    assert (env<bool>("CHANNEL_V2_FUND_APPROVED") ?? false) throw 861;
    if (step == 1) {
        val result = net.send(sw.address,createMessage({bounce:false,value:grams("0.2"),dest}));
        assert (result.waitForFirstTransaction() != null) throw 864;
        println("CHANNEL_V2_DEPLOY_SUBMITTED: true");
    } else {
        assert (net.runGetMethod<uint8>(vault!,"channelEscrowV2Status") == 0 &&
                net.runGetMethod<uint64>(vault!,"channelEscrowV2FundedAt") == 0 &&
                net.runGetMethod<uint256>(vault!,"channelEscrowV2DecisionHash") == 0) throw 865;
        val result = net.send(bw.address,createMessage({bounce:BounceMode.RichBounce,value:terms.price+terms.reserve,dest:vault!,body:funding}));
        result.waitForTrace();
        assert (net.runGetMethod<uint8>(vault!,"channelEscrowV2Status") == 1) throw 865;
        println("CHANNEL_V2_FUNDING_OBSERVED: true");
    }
}
