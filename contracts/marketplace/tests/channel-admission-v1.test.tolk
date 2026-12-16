import "@acton/build"
import "@acton/crypto"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/ChannelAdmissionV1"

fun admissionSetup(): (address,address,address,address,KeyPair,KeyPair,KeyPair) {
    testing.setNow(1700000000);
    val a = testing.treasury("admissionBuyerA").address;
    val b = testing.treasury("admissionBuyerB").address;
    val seller = testing.treasury("admissionSeller").address;
    val k0 = crypto.generateKeyPair();
    val k1 = crypto.generateKeyPair();
    val k2 = crypto.generateKeyPair();
    var keys: map<uint8,uint256> = [];
    keys.set(0,k0.publicKey);
    keys.set(1,k1.publicKey);
    keys.set(2,k2.publicKey);
    val storage = ChannelAdmissionV1Storage {
        assetCommitment: 123456,networkGlobalId:-3,validatorKeys:keys,
        epoch:0,listed:false,terms:beginCell().endCell(),winner:beginCell().endCell(),
        fundedAt:0,acceptedPrincipal:0,rejectedPrincipal:0,rejectedCount:0,refunds:ChannelAdmissionRefundLedger {receipts:[],progress:[],held:0,inFlight:0,paid:0,deficit:0}.toCell(),
    };
    val state: ContractState = {code:build("ChannelAdmissionV1"),data:storage.toCell()};
    val dest = AutoDeployAddress {workchain:0,stateInit:state};
    val gate = dest.calculateAddress();
    expect(net.send(seller,createMessage({bounce:false,value:grams("1"),dest}))).toHaveSuccessfulDeploy({to:gate});
    return (gate,a,b,seller,k0,k1,k2);
}

fun admissionSend(from:address,to:address,body:cell,value:coins):SendResultList {
    return net.send(from,createMessage({bounce:BounceMode.RichBounce,value,dest:to,body}));
}

fun admissionSign(statement:cell,k0:KeyPair,k1:KeyPair,k2:KeyPair?):Cell<ChannelAdmissionSignatures> {
    var sigs: map<uint8,cell> = [];
    sigs.set(0,beginCell().storeSlice(crypto.sign(k0.privateKey,statement)).endCell());
    sigs.set(1,beginCell().storeSlice(crypto.sign(k1.privateKey,statement)).endCell());
    if (k2 != null) { sigs.set(2,beginCell().storeSlice(crypto.sign(k2.privateKey,statement)).endCell()); }
    return ChannelAdmissionSignatures {signatures:sigs}.toCell();
}

fun admissionTerms(gate:address,seller:address,epoch:uint64,listed:bool,price:coins):cell {
    return ChannelAdmissionTerms {domain:0x43414131,networkGlobalId:-3,admission:gate,assetCommitment:123456,epoch,listed,commercial:ChannelAdmissionCommercial {seller,price,reserve:grams("0.2"),feeBps:0}.toCell()}.toCell();
}

fun admissionQuote(gate:address,terms:cell,buyer:address,orderId:uint128,amount:coins,until:uint64):cell {
    return ChannelAdmissionQuote {domain:0x43415131,networkGlobalId:-3,admission:gate,termsHash:terms.hash(),orderId,payUntil:until,parties:ChannelAdmissionQuoteParties {buyer,recipientCommitment:456,amount}.toCell()}.toCell();
}

fun admissionPublish(terms:cell,k0:KeyPair,k1:KeyPair,k2:KeyPair?):cell {
    return PublishChannelAdmissionV1 {statement:terms,signatures:admissionSign(terms,k0,k1,k2)}.toCell();
}

fun admissionFund(quote:cell,k0:KeyPair,k1:KeyPair,k2:KeyPair?):cell {
    return FundChannelAdmissionV1 {quote,signatures:admissionSign(quote,k0,k1,k2)}.toCell();
}

get fun `test admission first qualifying buyer wins and later payments are separately held`() {
    val (gate,a,b,seller,k0,k1,k2)=admissionSetup();
    val terms=admissionTerms(gate,seller,1,true,grams("1"));
    expect(admissionSend(seller,gate,admissionPublish(terms,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    val qa=admissionQuote(gate,terms,a,11,grams("1.2"),1700000300);
    val qb=admissionQuote(gate,terms,b,12,grams("1.2"),1700000300);
    expect(admissionSend(a,gate,admissionFund(qa,k0,k1,k2),grams("1.2"))).toHaveSuccessfulTx({to:gate});
    expect(net.runGetMethod<coins>(gate,"channelAdmissionAccepted")).toEqual(grams("1.2"));
    expect(net.runGetMethod<bool>(gate,"channelAdmissionListed")).toEqual(false);
    expect(admissionSend(b,gate,admissionFund(qb,k0,k1,k2),grams("1.2"))).toHaveSuccessfulTx({to:gate});
    expect(admissionSend(a,gate,admissionFund(qa,k0,k1,k2),grams("1.2"))).toHaveSuccessfulTx({to:gate});
    expect(net.runGetMethod<coins>(gate,"channelAdmissionAccepted")).toEqual(grams("1.2"));
    expect(net.runGetMethod<coins>(gate,"channelAdmissionRejected")).toEqual(grams("2.4"));
    expect(net.runGetMethod<uint64>(gate,"channelAdmissionRejectedCount")).toEqual(2);
    val winner=net.runGetMethod<ChannelAdmissionReceipt?>(gate,"channelAdmissionWinner");
    assert(winner != null) throw 900;
    expect(winner.payer).toEqual(a);
    expect(winner.orderId).toEqual(11);
    val next=admissionTerms(gate,seller,2,true,grams("2"));
    expect(admissionSend(seller,gate,admissionPublish(next,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:853});
}

get fun `test admission rejects unauthorized wrong value and stale quotes without consuming purchase right`() {
    val (gate,a,b,seller,k0,k1,k2)=admissionSetup();
    val t1=admissionTerms(gate,seller,1,true,grams("1"));
    expect(admissionSend(seller,gate,admissionPublish(t1,k0,k1,null),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:851});
    expect(admissionSend(seller,gate,admissionPublish(t1,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    val old=admissionQuote(gate,t1,a,21,grams("1.2"),1700000300);
    expect(admissionSend(b,gate,admissionFund(old,k0,k1,k2),grams("1.2"))).toHaveFailedTx({to:gate,exitCode:855});
    expect(admissionSend(a,gate,admissionFund(old,k0,k1,null),grams("1.2"))).toHaveFailedTx({to:gate,exitCode:851});
    expect(admissionSend(a,gate,admissionFund(old,k0,k1,k2),grams("1.1"))).toHaveFailedTx({to:gate,exitCode:854});
    val t2=admissionTerms(gate,seller,2,false,grams("1"));
    expect(admissionSend(seller,gate,admissionPublish(t2,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    expect(admissionSend(a,gate,admissionFund(old,k0,k1,k2),grams("1.2"))).toHaveSuccessfulTx({to:gate});
    expect(net.runGetMethod<coins>(gate,"channelAdmissionAccepted")).toEqual(0);
    expect(net.runGetMethod<coins>(gate,"channelAdmissionRejected")).toEqual(grams("1.2"));
    val t3=admissionTerms(gate,seller,3,true,grams("1"));
    expect(admissionSend(seller,gate,admissionPublish(t3,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    expect(admissionSend(seller,gate,admissionPublish(t1,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:853});
    val expired=admissionQuote(gate,t3,a,22,grams("1.2"),1699999999);
    expect(admissionSend(a,gate,admissionFund(expired,k0,k1,k2),grams("1.2"))).toHaveSuccessfulTx({to:gate});
    expect(net.runGetMethod<coins>(gate,"channelAdmissionAccepted")).toEqual(0);
    val valid=admissionQuote(gate,t3,b,23,grams("1.2"),1700000300);
    expect(admissionSend(b,gate,admissionFund(valid,k0,k1,k2),grams("1.2"))).toHaveSuccessfulTx({to:gate});
    expect(net.runGetMethod<coins>(gate,"channelAdmissionAccepted")).toEqual(grams("1.2"));
    expect(net.runGetMethod<coins>(gate,"channelAdmissionRejected")).toEqual(grams("2.4"));
}

fun admissionRefundStatement(gate:address,index:uint64,hash:uint256,attempt:uint8,action:uint8,dispatchHash:uint256,evidenceHash:uint256):cell {
    return ChannelAdmissionRefundStatement {domain:0x43415231,networkGlobalId:-3,admission:gate,receiptIndex:index,receiptHash:hash,attempt,action,expiresAt:1700000600,evidence:ChannelAdmissionRefundEvidence {dispatchHash,evidenceHash}.toCell()}.toCell();
}
fun admissionRefundBody(statement:cell,k0:KeyPair,k1:KeyPair,k2:KeyPair?):cell {
    return ResolveChannelRejectedPaymentV1 {statement,signatures:admissionSign(statement,k0,k1,k2)}.toCell();
}
fun admissionRefundFixture(): (address,address,address,address,KeyPair,KeyPair,KeyPair) {
    val (gate,a,b,seller,k0,k1,k2)=admissionSetup();
    val terms=admissionTerms(gate,seller,1,true,grams("1"));
    expect(admissionSend(seller,gate,admissionPublish(terms,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    val qa=admissionQuote(gate,terms,a,31,grams("1.2"),1700000300);
    val qb=admissionQuote(gate,terms,b,32,grams("1.2"),1700000300);
    expect(admissionSend(a,gate,admissionFund(qa,k0,k1,k2),grams("1.2"))).toHaveSuccessfulTx({to:gate});
    expect(admissionSend(b,gate,admissionFund(qb,k0,k1,k2),grams("1.2"))).toHaveSuccessfulTx({to:gate});
    return (gate,a,b,seller,k0,k1,k2);
}
get fun `test rejected payment full principal returns only to original payer and requires attested credit`() {
    val (gate,a,b,seller,k0,k1,k2)=admissionRefundFixture();
    val h=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash", [1]);
    val d=admissionRefundStatement(gate,1,h,1,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(d,k0,k1,null),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:851});
    val wrong=admissionRefundStatement(gate,1,h+1,1,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(wrong,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:858});
    val res=admissionSend(seller,gate,admissionRefundBody(d,k0,k1,k2),grams("0.1"));
    expect(res).toHaveSuccessfulTx({to:gate});
    expect(res).toHaveSuccessfulTx<ChannelRejectedRefundV1>({from:gate,to:b,value:grams("1.2")});
    val p=net.runGetMethod<ChannelAdmissionRefundProgress?>(gate,"channelAdmissionRefundProgress",[1]);
    assert(p!=null) throw 900;
    expect(p.status).toEqual(1);
    val (held,flight,paid,deficit)=net.runGetMethod<(coins,coins,coins,coins)>(gate,"channelAdmissionRefundAccounting");
    expect(held).toEqual(0);expect(flight).toEqual(grams("1.2"));expect(paid).toEqual(0);expect(deficit).toEqual(0);
    expect(admissionSend(seller,gate,admissionRefundBody(d,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:859});
    val confirm=admissionRefundStatement(gate,1,h,1,2,p.dispatchHash,12345);
    expect(admissionSend(seller,gate,admissionRefundBody(confirm,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    expect(admissionSend(seller,gate,admissionRefundBody(confirm,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:859});
    val (held2,flight2,paid2,deficit2)=net.runGetMethod<(coins,coins,coins,coins)>(gate,"channelAdmissionRefundAccounting");
    expect(held2).toEqual(0);expect(flight2).toEqual(0);expect(paid2).toEqual(grams("1.2"));expect(deficit2).toEqual(0);
    expect(net.runGetMethod<coins>(gate,"channelAdmissionAccepted")).toEqual(grams("1.2"));
    expect(net.runGetMethod<bool>(gate,"channelAdmissionListed")).toEqual(false);
    val winner=net.runGetMethod<ChannelAdmissionReceipt?>(gate,"channelAdmissionWinner");
    assert(winner!=null) throw 900;
    expect(winner.payer).toEqual(a);
}
