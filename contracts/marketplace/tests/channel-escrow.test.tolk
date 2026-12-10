import "@acton/build"
import "@acton/crypto"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/ChannelEscrow"

fun channelSetup(): (address,address,address,KeyPair,KeyPair,KeyPair) {
    testing.setNow(1700000000);
    val buyer = testing.treasury("channelBuyer").address;
    val seller = testing.treasury("channelSeller").address;
    val treasury = testing.treasury("channelTreasury").address;
    val k0 = crypto.generateKeyPair();
    val k1 = crypto.generateKeyPair();
    val k2 = crypto.generateKeyPair();
    var keys: map<uint8,uint256> = [];
    keys.set(0,k0.publicKey);
    keys.set(1,k1.publicKey);
    keys.set(2,k2.publicKey);
    val storage = ChannelEscrowStorage {
        parties: ChannelEscrowParties { buyer,seller,treasury }.toCell(),
        terms: ChannelEscrowTerms { orderId: 123,recipientCommitment: 456,price: grams("1"),reserve: grams("0.2"),feeBps: 100,payUntil: 1700000300,networkGlobalId: -3 }.toCell(),
        validatorKeys: keys,state: 0,fundedAt: 0,decisionHash: 0,
    };
    val state: ContractState = { code: build("ChannelEscrow"),data: storage.toCell() };
    val dest = AutoDeployAddress { workchain: 0,stateInit: state };
    val vault = dest.calculateAddress();
    expect(net.send(treasury,createMessage({bounce:false,value:grams("0.2"),dest}))).toHaveSuccessfulDeploy({to:vault});
    return (vault,buyer,seller,k0,k1,k2);
}

fun channelSend(from:address,to:address,body:cell,value:coins):SendResultList {
    return net.send(from,createMessage({bounce:BounceMode.RichBounce,value,dest:to,body}));
}

fun channelDecision(vault:address,outcome:uint8,expiresAt:uint64,costs:coins):cell {
    return ChannelEscrowDecision {domain:0x43484431,networkGlobalId:-3,vault,orderId:123,evidenceHash:789,outcome,costs,expiresAt}.toCell();
}

fun channelResolution(statement:cell,k0:KeyPair,k1:KeyPair,k2:KeyPair?):cell {
    var sigs: map<uint8,cell> = [];
    sigs.set(0,beginCell().storeSlice(crypto.sign(k0.privateKey,statement)).endCell());
    sigs.set(1,beginCell().storeSlice(crypto.sign(k1.privateKey,statement)).endCell());
    if (k2 != null) {
        sigs.set(2,beginCell().storeSlice(crypto.sign(k2.privateKey,statement)).endCell());
    }
    return ResolveChannelEscrow {statement,signatures:ChannelEscrowSignatures {signatures:sigs}.toCell()}.toCell();
}

get fun `test channel funds exact buyer order once and resolves only with three signatures`() {
    val (vault,buyer,seller,k0,k1,k2) = channelSetup();
    val fund = FundChannelEscrow {orderId:123}.toCell();
    expect(channelSend(seller,vault,fund,grams("1.2"))).toHaveFailedTx({to:vault,exitCode:811});
    expect(channelSend(buyer,vault,fund,grams("1.1"))).toHaveFailedTx({to:vault,exitCode:814});
    expect(channelSend(buyer,vault,FundChannelEscrow {orderId:124}.toCell(),grams("1.2"))).toHaveFailedTx({to:vault,exitCode:812});
    expect(channelSend(buyer,vault,fund,grams("1.2"))).toHaveSuccessfulTx({to:vault});
    expect(net.runGetMethod<uint8>(vault,"channelEscrowStatus")).toEqual(1);
    expect(channelSend(buyer,vault,fund,grams("1.2"))).toHaveFailedTx({to:vault,exitCode:812});
    val d = channelDecision(vault,1,1700000600,grams("0.01"));
    expect(channelSend(seller,vault,channelResolution(d,k0,k1,null),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:815});
    val result = channelSend(seller,vault,channelResolution(d,k0,k1,k2),grams("0.1"));
    expect(result).toHaveSuccessfulTx({to:vault});
    expect(result).toHaveSuccessfulTx({from:vault,to:seller});
    expect(result).toHaveSuccessfulTx({from:vault,to:buyer});
    expect(net.runGetMethod<uint8>(vault,"channelEscrowStatus")).toEqual(2);
    expect(channelSend(seller,vault,channelResolution(d,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:812});
}

get fun `test channel refuses early refund and accepts reviewed refund after window`() {
    val (vault,buyer,seller,k0,k1,k2) = channelSetup();
    expect(channelSend(buyer,vault,FundChannelEscrow {orderId:123}.toCell(),grams("1.2"))).toHaveSuccessfulTx({to:vault});
    val early = channelDecision(vault,2,1700000600,grams("0.01"));
    expect(channelSend(seller,vault,channelResolution(early,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:813});
    testing.setNow(1700090001);
    val d = channelDecision(vault,2,1700090600,grams("0.01"));
    val r = channelSend(seller,vault,channelResolution(d,k0,k1,k2),grams("0.1"));
    expect(r).toHaveSuccessfulTx({to:vault});
    expect(r).toHaveSuccessfulTx({from:vault,to:buyer});
    expect(net.runGetMethod<uint8>(vault,"channelEscrowStatus")).toEqual(3);
}
