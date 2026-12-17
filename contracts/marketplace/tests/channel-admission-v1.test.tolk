import "@acton/build"
import "@acton/crypto"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/ChannelAdmissionV1"
import "@contracts/AdmissionRejectRecipient"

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
        fundedAt:0,acceptedPrincipal:0,rejectedPrincipal:0,rejectedCount:0,refunds:ChannelAdmissionRefundLedger {receipts:[],progress:[],consumedEvidence:[],held:0,inFlight:0,paid:0,deficit:0}.toCell(),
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

fun admissionAssertAccounting(gate:address,heldExpected:coins,flightExpected:coins,paidExpected:coins,deficitExpected:coins) {
    val (held,flight,paid,deficit)=net.runGetMethod<(coins,coins,coins,coins)>(gate,"channelAdmissionRefundAccounting");
    expect(held).toEqual(heldExpected);
    expect(flight).toEqual(flightExpected);
    expect(paid).toEqual(paidExpected);
    expect(deficit).toEqual(deficitExpected);
    expect(held+flight+paid+deficit).toEqual(net.runGetMethod<coins>(gate,"channelAdmissionRejected"));
    expect(net.runGetMethod<coins>(gate,"channelAdmissionAccepted")).toEqual(grams("1.2"));
    expect(net.runGetMethod<bool>(gate,"channelAdmissionListed")).toEqual(false);
}
fun admissionProgress(gate:address,index:uint64):ChannelAdmissionRefundProgress {
    val p=net.runGetMethod<ChannelAdmissionRefundProgress?>(gate,"channelAdmissionRefundProgress",[index]);
    assert(p!=null) throw 900;
    return p;
}
fun admissionBounceFixture(): (address,address,address,address,KeyPair,KeyPair,KeyPair) {
    val (gate,a,b,seller,k0,k1,k2)=admissionRefundFixture();
    // Receipt 1 already belongs to B. The second rejected payer is a real
    // emulator contract which initially rejects refunds.
    val state:ContractState={code:build("AdmissionRejectRecipient"),data:AdmissionRejectRecipientStorage {controller:seller,gate,enabled:false,received:0,count:0}.toCell()};
    val dest=AutoDeployAddress {workchain:0,stateInit:state};
    val recipient=dest.calculateAddress();
    expect(net.send(seller,createMessage({bounce:false,value:grams("0.2"),dest}))).toHaveSuccessfulDeploy({to:recipient});
    val terms=admissionTerms(gate,seller,1,true,grams("1"));
    val q=admissionQuote(gate,terms,recipient,33,grams("1.2"),1700000300);
    val fund=admissionFund(q,k0,k1,k2);
    val result=admissionSend(seller,recipient,AdmissionFixtureFund {payment:fund,amount:grams("1.2")}.toCell(),grams("1.3"));
    expect(result).toHaveSuccessfulTx<FundChannelAdmissionV1>({from:recipient,to:gate});
    expect(net.runGetMethod<uint64>(gate,"channelAdmissionRejectedCount")).toEqual(2);
    admissionAssertAccounting(gate,grams("2.4"),0,0,0);
    return (gate,b,recipient,seller,k0,k1,k2);
}

get fun `test admission actual rejected recipient bounce exact deficit retry and isolated second liability`() {
    val (gate,b,recipient,seller,k0,k1,k2)=admissionBounceFixture();
    val h1=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[1]);
    val h2=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[2]);
    val first=admissionRefundStatement(gate,2,h2,1,1,0,0);
    val result=admissionSend(seller,gate,admissionRefundBody(first,k0,k1,k2),grams("0.1"));
    expect(result).toHaveSuccessfulTx<ResolveChannelRejectedPaymentV1>({to:gate});
    expect(result).toHaveFailedTx<ChannelRejectedRefundV1>({from:gate,to:recipient,exitCode:862});
    expect(result).toHaveBouncedTx({from:recipient,to:gate});
    val p=admissionProgress(gate,2);
    expect(p.status).toEqual(3);
    expect(p.attempt).toEqual(1);
    expect(p.returned>0 && p.returned<=grams("1.2")).toEqual(true);
    val shortage=grams("1.2")-p.returned;
    admissionAssertAccounting(gate,grams("1.2")+p.returned,0,0,shortage);
    expect(net.runGetMethod<coins>(recipient,"admissionFixtureReceived")).toEqual(0);
    val stale=admissionRefundStatement(gate,2,h2,1,2,p.dispatchHash,123);
    expect(admissionSend(seller,gate,admissionRefundBody(stale,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:859});
    val retry=admissionRefundStatement(gate,2,h2,2,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(retry,k0,k1,k2),shortage+grams("0.1")-1)).toHaveFailedTx({to:gate,exitCode:856});
    admissionAssertAccounting(gate,grams("1.2")+p.returned,0,0,shortage);
    // Refund unrelated receipt while the failed one is quarantined.
    val d1=admissionRefundStatement(gate,1,h1,1,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(d1,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx<ChannelRejectedRefundV1>({from:gate,to:b,value:grams("1.2")});
    admissionAssertAccounting(gate,p.returned,grams("1.2"),0,shortage);
    expect(admissionSend(seller,recipient,AdmissionFixtureEnable {}.toCell(),grams("0.02"))).toHaveSuccessfulTx({to:recipient});
    expect(admissionSend(seller,gate,admissionRefundBody(retry,k0,k1,k2),shortage+grams("0.1"))).toHaveSuccessfulTx<ChannelRejectedRefundV1>({from:gate,to:recipient,value:grams("1.2")});
    expect(net.runGetMethod<coins>(recipient,"admissionFixtureReceived")).toEqual(grams("1.2"));
    expect(net.runGetMethod<uint32>(recipient,"admissionFixtureCount")).toEqual(1);
    val p2=admissionProgress(gate,2);
    expect(p2.status).toEqual(1);
    expect(p2.attempt).toEqual(2);
    admissionAssertAccounting(gate,0,grams("2.4"),0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(stale,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:859});
    val done2=admissionRefundStatement(gate,2,h2,2,2,p2.dispatchHash,124);
    expect(admissionSend(seller,gate,admissionRefundBody(done2,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    admissionAssertAccounting(gate,0,grams("1.2"),grams("1.2"),0);
    val p1=admissionProgress(gate,1);
    val done1=admissionRefundStatement(gate,1,h1,1,2,p1.dispatchHash,125);
    expect(admissionSend(seller,gate,admissionRefundBody(done1,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    admissionAssertAccounting(gate,0,0,grams("2.4"),0);
    expect(admissionSend(seller,gate,admissionRefundBody(retry,k0,k1,k2),shortage+grams("0.1"))).toHaveFailedTx({to:gate,exitCode:859});
}

get fun `test admission second real bounce exhausts retry and preserves unpaid liability`() {
    val (gate,_,recipient,seller,k0,k1,k2)=admissionBounceFixture();
    val h=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[2]);
    val first=admissionRefundStatement(gate,2,h,1,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(first,k0,k1,k2),grams("0.1"))).toHaveBouncedTx({from:recipient,to:gate});
    val p=admissionProgress(gate,2);
    expect(p.status).toEqual(3);
    val retry=admissionRefundStatement(gate,2,h,2,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(retry,k0,k1,k2),grams("1.2")-p.returned+grams("0.1"))).toHaveBouncedTx({from:recipient,to:gate});
    val p2=admissionProgress(gate,2);
    expect(p2.status).toEqual(3);expect(p2.attempt).toEqual(2);
    admissionAssertAccounting(gate,grams("1.2")+p2.returned,0,0,grams("1.2")-p2.returned);
    val third=admissionRefundStatement(gate,2,h,3,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(third,k0,k1,k2),grams("1.2")-p2.returned+grams("0.1"))).toHaveFailedTx({to:gate,exitCode:859});
    expect(net.runGetMethod<coins>(recipient,"admissionFixtureReceived")).toEqual(0);
    admissionAssertAccounting(gate,grams("1.2")+p2.returned,0,0,grams("1.2")-p2.returned);
}

fun admissionFakeBounce(gate:address,index:uint64,hash:uint256,attempt:uint8):cell {
    return RichBounceBody {
        originalBody:ChannelRejectedRefundV1 {receiptIndex:index,receiptHash:hash,attempt,amount:grams("1.2")}.toCell(),
        originalInfo:RichBounceOriginalMsgInfo {valueCoins:grams("1.2"),valueExtra:[],createdLt:0,createdAt:0}.toCell(),
        bouncedByPhase:1,exitCode:777,computePhase:null,
    }.toCell();
}
get fun `test admission ignores wrong sender wrong attempt and stale bounce while credit is unknown`() {
    val (gate,a,b,seller,k0,k1,k2)=admissionRefundFixture();
    val h=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[1]);
    val d=admissionRefundStatement(gate,1,h,1,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(d,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx<ChannelRejectedRefundV1>({from:gate,to:b});
    val fake=createMessage({bounce:false,value:grams("1.2"),dest:gate,body:admissionFakeBounce(gate,1,h,1)}).bounced();
    expect(net.send(a,fake)).toHaveBouncedTx({from:a,to:gate});
    val wrong=createMessage({bounce:false,value:grams("1.2"),dest:gate,body:admissionFakeBounce(gate,1,h,2)}).bounced();
    expect(net.send(b,wrong)).toHaveBouncedTx({from:b,to:gate});
    // Same bytes in an ordinary message are not a protocol bounce.
    net.send(b,createMessage({bounce:false,value:grams("0.02"),dest:gate,body:admissionFakeBounce(gate,1,h,1)}));
    val p=admissionProgress(gate,1);
    expect(p.status).toEqual(1);
    admissionAssertAccounting(gate,0,grams("1.2"),0,0);
    val retry=admissionRefundStatement(gate,1,h,2,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(retry,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:859});
    val done=admissionRefundStatement(gate,1,h,1,2,p.dispatchHash,125);
    expect(admissionSend(seller,gate,admissionRefundBody(done,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    expect(net.send(b,fake)).toHaveBouncedTx({from:b,to:gate});
    admissionAssertAccounting(gate,0,0,grams("1.2"),0);
}

get fun `test admission exceptional recovery after second actual bounce needs fresh review and exact topup`() {
    val (gate,_,recipient,seller,k0,k1,k2)=admissionBounceFixture();
    val h=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[2]);
    val first=admissionRefundStatement(gate,2,h,1,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(first,k0,k1,k2),grams("0.1"))).toHaveBouncedTx({from:recipient,to:gate});
    val p=admissionProgress(gate,2);
    val retry=admissionRefundStatement(gate,2,h,2,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(retry,k0,k1,k2),grams("1.2")-p.returned+grams("0.1"))).toHaveBouncedTx({from:recipient,to:gate});
    val p2=admissionProgress(gate,2);
    expect(p2.status).toEqual(3);
    expect(p2.attempt).toEqual(2);
    val missing=admissionRefundStatement(gate,2,h,3,3,p2.dispatchHash,0);
    val amount=grams("1.2")-p2.returned+grams("0.1");
    expect(admissionSend(seller,gate,admissionRefundBody(missing,k0,k1,k2),amount)).toHaveFailedTx({to:gate,exitCode:857});
    val wrong=admissionRefundStatement(gate,2,h,3,3,1,777);
    expect(admissionSend(seller,gate,admissionRefundBody(wrong,k0,k1,k2),amount)).toHaveFailedTx({to:gate,exitCode:857});
    val recovery=admissionRefundStatement(gate,2,h,3,3,p2.dispatchHash,777);
    expect(admissionSend(seller,gate,admissionRefundBody(recovery,k0,k1,null),amount)).toHaveFailedTx({to:gate,exitCode:851});
    expect(admissionSend(seller,gate,admissionRefundBody(recovery,k0,k1,k2),amount-1)).toHaveFailedTx({to:gate,exitCode:856});
    admissionAssertAccounting(gate,grams("1.2")+p2.returned,0,0,grams("1.2")-p2.returned);
    expect(admissionSend(seller,recipient,AdmissionFixtureEnable {}.toCell(),grams("0.02"))).toHaveSuccessfulTx({to:recipient});
    expect(admissionSend(seller,gate,admissionRefundBody(recovery,k0,k1,k2),amount)).toHaveSuccessfulTx<ChannelRejectedRefundV1>({from:gate,to:recipient,value:grams("1.2")});
    val p3=admissionProgress(gate,2);
    expect(p3.status).toEqual(1);
    expect(p3.attempt).toEqual(3);
    expect(net.runGetMethod<uint32>(recipient,"admissionFixtureCount")).toEqual(1);
    expect(admissionSend(seller,gate,admissionRefundBody(recovery,k0,k1,k2),amount)).toHaveFailedTx({to:gate,exitCode:859});
    val reused=admissionRefundStatement(gate,2,h,3,2,p3.dispatchHash,777);
    expect(admissionSend(seller,gate,admissionRefundBody(reused,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:860});
    val done=admissionRefundStatement(gate,2,h,3,2,p3.dispatchHash,778);
    expect(admissionSend(seller,gate,admissionRefundBody(done,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    admissionAssertAccounting(gate,grams("1.2"),0,grams("1.2"),0);
}

get fun `test admission final credit evidence cannot be reused across separate rejected receipts`() {
    val (gate,_,b,seller,k0,k1,k2)=admissionRefundFixture();
    val terms=admissionTerms(gate,seller,1,true,grams("1"));
    val q=admissionQuote(gate,terms,b,32,grams("1.2"),1700000300);
    expect(admissionSend(b,gate,admissionFund(q,k0,k1,k2),grams("1.2"))).toHaveSuccessfulTx({to:gate});
    val h1=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[1]);
    val h2=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[2]);
    val d1=admissionRefundStatement(gate,1,h1,1,1,0,0);
    val d2=admissionRefundStatement(gate,2,h2,1,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(d1,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx<ChannelRejectedRefundV1>({from:gate,to:b});
    expect(admissionSend(seller,gate,admissionRefundBody(d2,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx<ChannelRejectedRefundV1>({from:gate,to:b});
    val p1=admissionProgress(gate,1);
    val p2=admissionProgress(gate,2);
    val ok=admissionRefundStatement(gate,1,h1,1,2,p1.dispatchHash,999);
    expect(admissionSend(seller,gate,admissionRefundBody(ok,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    val replay=admissionRefundStatement(gate,2,h2,1,2,p2.dispatchHash,999);
    expect(admissionSend(seller,gate,admissionRefundBody(replay,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:860});
    admissionAssertAccounting(gate,0,grams("1.2"),grams("1.2"),0);
    val done=admissionRefundStatement(gate,2,h2,1,2,p2.dispatchHash,1000);
    expect(admissionSend(seller,gate,admissionRefundBody(done,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    admissionAssertAccounting(gate,0,0,grams("2.4"),0);
}

get fun `test admission third actual bounce leaves quarantined liability and no fourth send`() {
    val (gate,_,recipient,seller,k0,k1,k2)=admissionBounceFixture();
    val h=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[2]);
    val d=admissionRefundStatement(gate,2,h,1,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(d,k0,k1,k2),grams("0.1"))).toHaveBouncedTx({from:recipient,to:gate});
    val p=admissionProgress(gate,2);
    val retry=admissionRefundStatement(gate,2,h,2,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(retry,k0,k1,k2),grams("1.2")-p.returned+grams("0.1"))).toHaveBouncedTx({from:recipient,to:gate});
    val p2=admissionProgress(gate,2);
    val recovery=admissionRefundStatement(gate,2,h,3,3,p2.dispatchHash,778);
    expect(admissionSend(seller,gate,admissionRefundBody(recovery,k0,k1,k2),grams("1.2")-p2.returned+grams("0.1"))).toHaveBouncedTx({from:recipient,to:gate});
    val p3=admissionProgress(gate,2);
    expect(p3.status).toEqual(3);
    expect(p3.attempt).toEqual(3);
    val fourth=admissionRefundStatement(gate,2,h,4,3,p3.dispatchHash,779);
    expect(admissionSend(seller,gate,admissionRefundBody(fourth,k0,k1,k2),grams("1.2")-p3.returned+grams("0.1"))).toHaveFailedTx({to:gate,exitCode:859});
    admissionAssertAccounting(gate,grams("1.2")+p3.returned,0,0,grams("1.2")-p3.returned);
    // Unclassified non-bounce top-up must not erase the exhausted liability.
    expect(net.send(seller,createMessage({bounce:false,value:grams("0.3"),dest:gate,body:beginCell().endCell()}))).toHaveSuccessfulTx({to:gate});
    admissionAssertAccounting(gate,grams("1.2")+p3.returned,0,0,grams("1.2")-p3.returned);
    val staleCredit=admissionRefundStatement(gate,2,h,3,2,p3.dispatchHash,780);
    expect(admissionSend(seller,gate,admissionRefundBody(staleCredit,k0,k1,k2),grams("0.1"))).toHaveFailedTx({to:gate,exitCode:859});
    // An unrelated receipt still belongs to its own payer; it must not
    // absorb the exhausted receipt's deficit or release the winning funds.
    val other=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[1]);
    val otherReceipt=net.runGetMethod<ChannelAdmissionReceipt?>(gate,"channelAdmissionRejectedReceipt",[1]);
    assert(otherReceipt!=null) throw 900;
    val dispatchOther=admissionRefundStatement(gate,1,other,1,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(dispatchOther,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx<ChannelRejectedRefundV1>({from:gate,to:otherReceipt.payer,value:grams("1.2")});
    val po=admissionProgress(gate,1);
    val creditOther=admissionRefundStatement(gate,1,other,1,2,po.dispatchHash,781);
    expect(admissionSend(seller,gate,admissionRefundBody(creditOther,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    admissionAssertAccounting(gate,p3.returned,0,grams("1.2"),grams("1.2")-p3.returned);
    val finalProgress=admissionProgress(gate,2);
    expect(finalProgress.status).toEqual(3);
    expect(finalProgress.attempt).toEqual(3);
    expect(finalProgress.returned).toEqual(p3.returned);
    expect(finalProgress.dispatchHash).toEqual(p3.dispatchHash);
    expect(net.runGetMethod<coins>(recipient,"admissionFixtureReceived")).toEqual(0);
}

get fun `test admission small unsolicited transfers and bad payment values do not change liabilities`() {
    val (gate,a,b,seller,k0,k1,k2)=admissionRefundFixture();
    val h=net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[1]);
    val terms=admissionTerms(gate,seller,1,true,grams("1"));
    val q=admissionQuote(gate,terms,b,77,grams("1.2"),1700000300);
    var i=0;
    while (i<16) {
        // Actual emulator transactions. Empty and malformed non-bounce
        // messages may affect balance/fees but cannot create a purchase receipt.
        net.send(b,createMessage({bounce:false,value:grams("0.001"),dest:gate,body:beginCell().endCell()}));
        net.send(a,createMessage({bounce:false,value:grams("0.001"),dest:gate,body:beginCell().storeUint(0x12345678,32).endCell()}));
        i+=1;
    }
    expect(admissionSend(b,gate,admissionFund(q,k0,k1,k2),grams("0.05"))).toHaveFailedTx({to:gate,exitCode:854});
    expect(net.runGetMethod<uint64>(gate,"channelAdmissionRejectedCount")).toEqual(1);
    expect(net.runGetMethod<uint256>(gate,"channelAdmissionReceiptHash",[1])).toEqual(h);
    admissionAssertAccounting(gate,grams("1.2"),0,0,0);
    val dispatch=admissionRefundStatement(gate,1,h,1,1,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(dispatch,k0,k1,k2),grams("0.1")-1)).toHaveFailedTx({to:gate,exitCode:856});
    admissionAssertAccounting(gate,grams("1.2"),0,0,0);
    expect(admissionSend(seller,gate,admissionRefundBody(dispatch,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx<ChannelRejectedRefundV1>({from:gate,to:b,value:grams("1.2")});
    val p=admissionProgress(gate,1);
    val credit=admissionRefundStatement(gate,1,h,1,2,p.dispatchHash,910);
    expect(admissionSend(seller,gate,admissionRefundBody(credit,k0,k1,k2),grams("0.1"))).toHaveSuccessfulTx({to:gate});
    admissionAssertAccounting(gate,0,0,grams("1.2"),0);
}
