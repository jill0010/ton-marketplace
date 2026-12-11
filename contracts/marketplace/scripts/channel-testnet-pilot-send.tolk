// Private real-channel pilot using only the two previously exercised Testnet
// wallets. No auto-run. Node wrapper requires durable per-order send locks.
import "@acton/build"
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/ChannelEscrow"

fun main() {
    val step = env<int>("CHANNEL_PILOT_STEP") ?? 0;
    assert ((env<int>("CHANNEL_PILOT_NETWORK") ?? 0) == -3) throw 861;
    val requestedOrder = env<int>("CHANNEL_PILOT_ORDER") ?? 0;
    assert (requestedOrder != 0x3910f03d511c48f5bfb4ba430ab3c760 && requestedOrder != 0xc6748931ec334cfcb3f3d7f402fe973b && requestedOrder != 48514785071) throw 862;
    val swapped = requestedOrder == 0x060589830d064c8aae443544d24748fd;
    val treasury = address("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0");
    val originalSeller = address("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu");
    val buyer = swapped ? originalSeller : treasury;
    val seller = swapped ? treasury : originalSeller;
    val sw = scripts.wallet(swapped ? "treasury" : "deployer");
    val bw = scripts.wallet(swapped ? "deployer" : "treasury");
    assert (sw.address == seller && bw.address == buyer && sw.address != bw.address) throw 862;
    if (step == 0) {
        println("CHANNEL_PILOT_WALLET_PROFILES_MATCHED: true");
        return;
    }
    assert ((env<bool>("CHANNEL_PILOT_APPROVED") ?? false) && (step == 1 || step == 2)) throw 861;
    val data = env<cell>("CHANNEL_PILOT_DATA");
    val vault = env<address>("CHANNEL_PILOT_VAULT");
    val order = env<int>("CHANNEL_PILOT_ORDER");
    val expiry = env<int>("CHANNEL_PILOT_EXPIRY");
    assert (data != null && vault != null && order != null && expiry != null) throw 863;
    assert (vault! != address("0:1a9a05edf72cff648fc0ff863d5bed7823d6c9bd1a476ebe1c851e35c7044ef2") && order! != 48514785071) throw 863;
    val s = ChannelEscrowStorage.fromCell(data!);
    val parties = s.parties.load();
    val terms = s.terms.load();
    assert (s.state == 0 && s.fundedAt == 0 && s.decisionHash == 0 &&
            terms.orderId == order! && terms.payUntil == expiry! && terms.networkGlobalId == -3 &&
            terms.price > 0 && terms.price <= grams("1") && (!swapped || terms.price == grams("0.01")) && terms.reserve == grams("0.2") && terms.feeBps == 0 &&
            parties.buyer == buyer && parties.seller == seller && parties.treasury == treasury) throw 863;
    val code = build("ChannelEscrow");
    assert (code.hash() == 0xbf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e) throw 863;
    val init: ContractState = {code:code,data:data!};
    val dest = AutoDeployAddress {workchain:0,stateInit:init};
    assert (dest.calculateAddress() == vault!) throw 863;
    if (step == 1) {
        val result = net.send(sw.address,createMessage({bounce:false,value:grams("0.2"),dest}));
        assert (result.waitForFirstTransaction() != null) throw 864;
        println("CHANNEL_PILOT_DEPLOY_SUBMITTED: true");
    } else {
        assert (net.runGetMethod<uint8>(vault!,"channelEscrowStatus") == 0 &&
                net.runGetMethod<uint64>(vault!,"channelEscrowFundedAt") == 0 &&
                net.runGetMethod<uint256>(vault!,"channelEscrowDecisionHash") == 0) throw 865;
        val result = net.send(bw.address,createMessage({bounce:BounceMode.RichBounce,value:terms.price+terms.reserve,dest:vault!,body:FundChannelEscrow {orderId:terms.orderId}.toCell()}));
        result.waitForTrace();
        assert (net.runGetMethod<uint8>(vault!,"channelEscrowStatus") == 1) throw 865;
        println("CHANNEL_PILOT_FUNDING_OBSERVED: true");
    }
}
