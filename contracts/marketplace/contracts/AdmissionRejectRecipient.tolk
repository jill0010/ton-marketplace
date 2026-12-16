import "ChannelAdmissionV1"

// Emulator-only synthetic payer. Never use this fixture as a deployed wallet.
struct AdmissionRejectRecipientStorage {
    controller: address
    gate: address
    enabled: bool
    received: coins
    count: uint32
}
struct (0x4341f101) AdmissionFixtureFund {
    payment: cell
    amount: coins
}
struct (0x4341f102) AdmissionFixtureEnable {}
type AdmissionFixtureMessage = AdmissionFixtureFund | AdmissionFixtureEnable | ChannelRejectedRefundV1

contract AdmissionRejectRecipient {
    author: "TON Market"
    version: "0.1.0"
    description: "Emulator-only rejection recipient for real refund bounce tests"
    storage: AdmissionRejectRecipientStorage
    incomingMessages: AdmissionFixtureMessage
}
fun onInternalMessage(in: InMessage) {
    if (in.body.isEmpty()) { return; }
    val msg = lazy AdmissionFixtureMessage.fromSlice(in.body);
    var s = AdmissionRejectRecipientStorage.fromCell(contract.getData());
    match (msg) {
        AdmissionFixtureFund => {
            assert (in.senderAddress == s.controller && msg.amount > 0 && in.valueCoins >= msg.amount + grams("0.1")) throw 861;
            createMessage({bounce:BounceMode.RichBounce,value:msg.amount,dest:s.gate,body:msg.payment}).send(SEND_MODE_PAY_FEES_SEPARATELY);
        }
        AdmissionFixtureEnable => {
            assert (in.senderAddress == s.controller) throw 861;
            s.enabled = true;
            contract.setData(s.toCell());
        }
        ChannelRejectedRefundV1 => {
            assert (in.senderAddress == s.gate && s.enabled && msg.amount == in.valueCoins) throw 862;
            s.received += in.valueCoins;
            s.count += 1;
            contract.setData(s.toCell());
        }
    }
}
fun onBouncedMessage(_in: InMessageBounced) {}
get fun admissionFixtureReceived(): coins { return AdmissionRejectRecipientStorage.fromCell(contract.getData()).received; }
get fun admissionFixtureCount(): uint32 { return AdmissionRejectRecipientStorage.fromCell(contract.getData()).count; }
