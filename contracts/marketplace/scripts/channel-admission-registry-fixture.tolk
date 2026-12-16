// Offline deterministic fixture only; no wallet, no network or broadcast.
import "@acton/build"
import "@acton/io"
import "@acton/env"
import "@acton/emulation/network"
import "@acton/emulation/testing"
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
    val seller = env<address>("ADMISSION_FIXTURE_SELLER");
    val buyer = env<address>("ADMISSION_FIXTURE_BUYER");
    assert (seller != null && buyer != null && seller! != buyer!) throw 851;
    val terms = ChannelAdmissionTerms {domain:0x43414131,networkGlobalId:-3,admission:dest.calculateAddress(),assetCommitment:storage.assetCommitment,epoch:7,listed:true,
        commercial:ChannelAdmissionCommercial {seller:seller!,price:grams("20"),reserve:grams("0.2"),feeBps:0}.toCell()}.toCell();
    val quote = ChannelAdmissionQuote {domain:0x43415131,networkGlobalId:-3,admission:dest.calculateAddress(),termsHash:terms.hash(),orderId:0x12345678123412341234000000000005,payUntil:1700000020,
        parties:ChannelAdmissionQuoteParties {buyer:buyer!,recipientCommitment:0x4444444444444444444444444444444444444444444444444444444444444444,amount:grams("20.2")}.toCell()}.toCell();
    println("ADMISSION_FIXTURE_TERMS_HASH: {}",terms.hash());
    println("ADMISSION_FIXTURE_QUOTE_HASH: {}",quote.hash());
    println("ADMISSION_FIXTURE_EMU_SELLER: {}",testing.treasury("p33AssemblySeller").address);
    println("ADMISSION_FIXTURE_EMU_BUYER: {}",testing.treasury("p33AssemblyBuyer").address);
    println("ADMISSION_FIXTURE_EMU_OTHER: {}",testing.treasury("p33AssemblyOther").address);
}
