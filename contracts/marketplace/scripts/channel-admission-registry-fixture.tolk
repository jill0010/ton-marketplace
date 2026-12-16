// Offline deterministic fixture only; no wallet, no network or broadcast.
import "@acton/build"
import "@acton/io"
import "@acton/emulation/network"
import "@contracts/ChannelAdmissionV1"

fun main() {
    var keys: map<uint8,uint256> = [];
    keys.set(0,0x1111111111111111111111111111111111111111111111111111111111111111);
    keys.set(1,0x2222222222222222222222222222222222222222222222222222222222222222);
    keys.set(2,0x3333333333333333333333333333333333333333333333333333333333333333);
    val storage = ChannelAdmissionV1Storage {
        assetCommitment:0x07295502748cbdd4ff0747a5de1b4a434ef5f3b0a4e77a8590f62cf60e3f20d6,
        networkGlobalId:-3,validatorKeys:keys,epoch:0,listed:false,
        terms:beginCell().endCell(),winner:beginCell().endCell(),fundedAt:0,
        acceptedPrincipal:0,rejectedPrincipal:0,rejectedCount:0,
        refunds:ChannelAdmissionRefundLedger {receipts:[],progress:[],consumedEvidence:[],held:0,inFlight:0,paid:0,deficit:0}.toCell(),
    };
    val init: ContractState = {code:build("ChannelAdmissionV1"),data:storage.toCell()};
    val dest = AutoDeployAddress {workchain:0,stateInit:init};
    println("ADMISSION_FIXTURE_ADDRESS: {}",dest.calculateAddress());
    println("ADMISSION_FIXTURE_CODE_HASH: {}",init.code.hash());
    println("ADMISSION_FIXTURE_DATA_HASH: {}",init.data.hash());
}
