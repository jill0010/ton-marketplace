// Synthetic channel fixture only. No Telegram asset or Supabase order.
// Use only the explicit Testnet workflow; compile/describe never send.
import "@acton/build"
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/ChannelEscrow"

fun main() {
    val buyer = env<address>("CHANNEL_FIXTURE_BUYER");
    val seller = env<address>("CHANNEL_FIXTURE_SELLER");
    val treasury = env<address>("CHANNEL_FIXTURE_TREASURY");
    val nonce = env<int>("CHANNEL_FIXTURE_NONCE");
    val deadline = env<int>("CHANNEL_FIXTURE_DEADLINE");
    assert (buyer != null && seller != null && treasury != null && buyer! != seller!) throw 851;
    assert (nonce != null && nonce! > 0 && nonce! < 9223372036854775807) throw 851;
    assert (deadline != null && deadline! > 0 && deadline! <= 4294967295) throw 851;
    var keys: map<uint8,uint256> = [];
    // Existing Testnet verifier public keys; never use production keys.
    keys.set(0,91583129736447748137358088811709055138823580345195037503481727538127505440433);
    keys.set(1,86538561694385596698203718321630176019928528025319316782943817652228733931955);
    keys.set(2,21426681939528249340441595822601297168026381293261918731440585434661929731111);
    // Synthetic commitment cannot refer to a real Telegram recipient.
    val commitment = beginCell().storeUint(0x43484631,32).storeUint(nonce!,128).endCell().hash();
    val storage = ChannelEscrowStorage {
        parties: ChannelEscrowParties {buyer:buyer!,seller:seller!,treasury:treasury!}.toCell(),
        terms: ChannelEscrowTerms {orderId:nonce! as uint128,recipientCommitment:commitment,price:grams("0.01"),reserve:grams("0.2"),feeBps:0,payUntil:deadline! as uint64,networkGlobalId:-3}.toCell(),
        validatorKeys:keys,state:0,fundedAt:0,decisionHash:0,
    };
    val init: ContractState = {code:build("ChannelEscrow"),data:storage.toCell()};
    val dest = AutoDeployAddress {workchain:0,stateInit:init};
    val vault = dest.calculateAddress();
    println("CHANNEL_FIXTURE_VAULT: {}",vault);
    println("CHANNEL_FIXTURE_CODE_HASH: {}",init.code.hash());
    println("CHANNEL_FIXTURE_DATA_HASH: {}",init.data.hash());
    println("CHANNEL_FIXTURE_ORDER: {}",nonce!);
    println("CHANNEL_FIXTURE_DEADLINE: {}",deadline!);
    if (env<bool>("CHANNEL_FIXTURE_DESCRIBE_ONLY") ?? true) { return; }
    assert ((env<int>("CHANNEL_FIXTURE_NETWORK") ?? 0) == -3) throw 852;
    assert (env<bool>("CHANNEL_FIXTURE_APPROVED") ?? false) throw 852;
    assert ((env<int>("CHANNEL_FIXTURE_RUN_ATTEMPT") ?? 0) == 1) throw 852;
    val pinned = env<address>("CHANNEL_FIXTURE_PINNED_VAULT");
    assert (pinned != null && pinned! == vault) throw 852;
    val step = env<int>("CHANNEL_FIXTURE_STEP") ?? 0;
    assert (step >= 1 && step <= 3) throw 852;
    if (step == 3) {
        val status = net.runGetMethod<uint8>(vault,"channelEscrowStatus");
        assert (status == 1) throw 853;
        val funded = net.runGetMethod<uint64>(vault,"channelEscrowFundedAt");
        assert (funded > 0 && funded <= deadline!) throw 853;
        println("CHANNEL_FIXTURE_FUNDED_AT: {}",funded);
        println("CHANNEL_FIXTURE_FUNDED_OBSERVED: true");
        return;
    }
    val wallet = scripts.wallet("treasury");
    assert (wallet.address == buyer!) throw 852;
    if (step == 1) {
        val result = net.send(wallet.address,createMessage({bounce:false,value:grams("0.2"),dest}));
        assert (result.waitForFirstTransaction() != null) throw 854;
        println("CHANNEL_FIXTURE_DEPLOY_SUBMITTED: true");
    } else {
        assert (net.runGetMethod<uint8>(vault,"channelEscrowStatus") == 0) throw 853;
        val result = net.send(wallet.address,createMessage({bounce:BounceMode.RichBounce,value:grams("0.21"),dest:vault,body:FundChannelEscrow {orderId:nonce! as uint128}.toCell()}));
        result.waitForTrace();
        assert (net.runGetMethod<uint8>(vault,"channelEscrowStatus") == 1) throw 854;
        println("CHANNEL_FIXTURE_PAYMENT_OBSERVED: true");
    }
}
