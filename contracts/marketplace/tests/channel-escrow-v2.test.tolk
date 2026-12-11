import "@acton/build"
import "@acton/crypto"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/ChannelEscrowV2"

fun channelV2Setup(feeBps: uint16): (address,address,address,KeyPair,KeyPair,KeyPair) {
    testing.setNow(1700000000);
    val buyer = testing.treasury("channelV2Buyer").address;
    val seller = testing.treasury("channelV2Seller").address;
    val treasury = testing.treasury("channelV2Treasury").address;
    val k0 = crypto.generateKeyPair();
    val k1 = crypto.generateKeyPair();
    val k2 = crypto.generateKeyPair();
    var keys: map<uint8,uint256> = [];
    keys.set(0,k0.publicKey);
    keys.set(1,k1.publicKey);
    keys.set(2,k2.publicKey);
    val storage = ChannelEscrowV2Storage {
        parties: ChannelEscrowV2Parties { buyer,seller,treasury }.toCell(),
        terms: ChannelEscrowV2Terms { orderId: 123,recipientCommitment: 456,price: grams("1"),reserve: grams("0.2"),feeBps,payUntil: 1700000300,networkGlobalId: -3 }.toCell(),
        validatorKeys: keys,state: 0,fundedAt: 0,decisionHash: 0,
    };
    val state: ContractState = { code: build("ChannelEscrowV2"),data: storage.toCell() };
    val dest = AutoDeployAddress { workchain: 0,stateInit: state };
    val vault = dest.calculateAddress();
    expect(net.send(treasury,createMessage({bounce:false,value:grams("0.2"),dest}))).toHaveSuccessfulDeploy({to:vault});
    return (vault,buyer,seller,k0,k1,k2);
}

fun channelV2Send(from:address,to:address,body:cell,value:coins):SendResultList {
    return net.send(from,createMessage({bounce:BounceMode.RichBounce,value,dest:to,body}));
}

fun channelV2Decision(vault:address,outcome:uint8,expiresAt:uint64,costs:coins):cell {
    return ChannelEscrowV2Decision {domain:0x43484432,networkGlobalId:-3,vault,orderId:123,evidenceHash:789,outcome,costs,expiresAt,allocation:ChannelEscrowV2Allocation {buyerPrincipal:0,agreementHash:0}.toCell()}.toCell();
}

fun channelV2Resolution(statement:cell,k0:KeyPair,k1:KeyPair,k2:KeyPair?):cell {
    var sigs: map<uint8,cell> = [];
    sigs.set(0,beginCell().storeSlice(crypto.sign(k0.privateKey,statement)).endCell());
    sigs.set(1,beginCell().storeSlice(crypto.sign(k1.privateKey,statement)).endCell());
    if (k2 != null) {
        sigs.set(2,beginCell().storeSlice(crypto.sign(k2.privateKey,statement)).endCell());
    }
    return ResolveChannelEscrowV2 {statement,signatures:ChannelEscrowV2Signatures {signatures:sigs}.toCell()}.toCell();
}

get fun `test channel V2 funds exact buyer order once and resolves only with three signatures`() {
    val (vault,buyer,seller,k0,k1,k2) = channelV2Setup(100);
    val fund = FundChannelEscrowV2 {orderId:123}.toCell();
    expect(channelV2Send(seller,vault,fund,grams("1.2"))).toHaveFailedTx({to:vault,exitCode:811});
    expect(channelV2Send(buyer,vault,fund,grams("1.1"))).toHaveFailedTx({to:vault,exitCode:814});
    expect(channelV2Send(buyer,vault,FundChannelEscrowV2 {orderId:124}.toCell(),grams("1.2"))).toHaveFailedTx({to:vault,exitCode:812});
    expect(channelV2Send(buyer,vault,fund,grams("1.2"))).toHaveSuccessfulTx({to:vault});
    expect(net.runGetMethod<uint8>(vault,"channelEscrowV2Status")).toEqual(1);
    expect(channelV2Send(buyer,vault,fund,grams("1.2"))).toHaveFailedTx({to:vault,exitCode:812});
    val d = channelV2Decision(vault,1,1700000600,grams("0.01"));
    expect(channelV2Send(seller,vault,channelV2Resolution(d,k0,k1,null),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:815});
    val result = channelV2Send(seller,vault,channelV2Resolution(d,k0,k1,k2),grams("0.1"));
    expect(result).toHaveSuccessfulTx({to:vault});
    expect(result).toHaveSuccessfulTx({from:vault,to:seller});
    expect(result).toHaveSuccessfulTx({from:vault,to:buyer});
    expect(net.runGetMethod<uint8>(vault,"channelEscrowV2Status")).toEqual(2);
    expect(channelV2Send(seller,vault,channelV2Resolution(d,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:812});
}

get fun `test channel V2 refuses early refund and accepts reviewed refund after window`() {
    val (vault,buyer,seller,k0,k1,k2) = channelV2Setup(100);
    expect(channelV2Send(buyer,vault,FundChannelEscrowV2 {orderId:123}.toCell(),grams("1.2"))).toHaveSuccessfulTx({to:vault});
    val early = channelV2Decision(vault,2,1700000600,grams("0.01"));
    expect(channelV2Send(seller,vault,channelV2Resolution(early,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:813});
    testing.setNow(1700090001);
    val d = channelV2Decision(vault,2,1700090600,grams("0.01"));
    val r = channelV2Send(seller,vault,channelV2Resolution(d,k0,k1,k2),grams("0.1"));
    expect(r).toHaveSuccessfulTx({to:vault});
    expect(r).toHaveSuccessfulTx({from:vault,to:buyer});
    expect(net.runGetMethod<uint8>(vault,"channelEscrowV2Status")).toEqual(3);
}

fun channelV2Split(vault:address,buyerPrincipal:coins,agreementHash:uint256,costs:coins,expiresAt:uint64):cell {
    return ChannelEscrowV2Decision {domain:0x43484432,networkGlobalId:-3,vault,orderId:123,evidenceHash:789,outcome:3,costs,expiresAt,allocation:ChannelEscrowV2Allocation {buyerPrincipal,agreementHash}.toCell()}.toCell();
}
get fun `test channel V2 split rejects early or invalid amounts and needs three signatures`() {
    val (vault,buyer,seller,k0,k1,k2) = channelV2Setup(0);
    expect(channelV2Send(buyer,vault,FundChannelEscrowV2 {orderId:123}.toCell(),grams("1.2"))).toHaveSuccessfulTx({to:vault});
    val early = channelV2Split(vault,grams("0.4"),1234,0,1700000600);
    expect(channelV2Send(seller,vault,channelV2Resolution(early,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:813});
    testing.setNow(1700090001);
    val excess = channelV2Split(vault,grams("1.000000001"),1234,0,1700090600);
    expect(channelV2Send(seller,vault,channelV2Resolution(excess,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:814});
    val missing = channelV2Split(vault,grams("0.4"),0,0,1700090600);
    expect(channelV2Send(seller,vault,channelV2Resolution(missing,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:814});
    val cost = channelV2Split(vault,grams("0.4"),1234,1,1700090600);
    expect(channelV2Send(seller,vault,channelV2Resolution(cost,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:814});
    val d = channelV2Split(vault,grams("0.4"),1234,0,1700090600);
    expect(channelV2Send(seller,vault,channelV2Resolution(d,k0,k1,null),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:815});
    val result = channelV2Send(seller,vault,channelV2Resolution(d,k0,k1,k2),grams("0.1"));
    expect(result).toHaveSuccessfulTx({to:vault});
    expect(result).toHaveSuccessfulTx({from:vault,to:buyer});
    expect(result).toHaveSuccessfulTx({from:vault,to:seller});
    expect(net.runGetMethod<uint8>(vault,"channelEscrowV2Status")).toEqual(5);
    expect(channelV2Send(seller,vault,channelV2Resolution(d,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:812});
}
get fun `test channel V2 split forbids bypassing nonzero fee`() {
    val (vault,buyer,seller,k0,k1,k2) = channelV2Setup(100);
    expect(channelV2Send(buyer,vault,FundChannelEscrowV2 {orderId:123}.toCell(),grams("1.2"))).toHaveSuccessfulTx({to:vault});
    testing.setNow(1700090001);
    val d = channelV2Split(vault,grams("0.4"),1234,0,1700090600);
    expect(channelV2Send(seller,vault,channelV2Resolution(d,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:vault,exitCode:814});
}
