import "@acton/build"
import "@acton/crypto"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/NFTAuctionV1"
import "@wrappers/MockNFTItem.gen"

fun auctionTestSend(from: address, to: address, body: cell, value: coins): SendResultList {
    return net.send(from, createMessage({bounce: BounceMode.RichBounce, value, dest: to, body}));
}
fun auctionTestSetup(feeBps: uint16 = 0): (address, address, address, MockNFTItem, KeyPair, KeyPair, KeyPair) {
    testing.setNow(1700000000);
    val seller = testing.treasury("auctionSeller").address;
    val manager = testing.treasury("auctionOperator").address;
    val nft = MockNFTItem.fromStorage({owner: seller});
    expect(nft.deploy(seller, {value: grams("0.1")})).toHaveSuccessfulDeploy({to: nft.address});
    val treasury = testing.treasury("auctionTreasury").address;
    val k0 = crypto.generateKeyPair();
    val k1 = crypto.generateKeyPair();
    val k2 = crypto.generateKeyPair();
    var keys: map<uint8, uint256> = [];
    keys.set(0, k0.publicKey);
    keys.set(1, k1.publicKey);
    keys.set(2, k2.publicKey);
    val storage = AuctionStorage {
        settlement: AuctionSettlementState {
            config: AuctionSettlementConfig {treasury, networkGlobalId: -3, keys}.toCell(),
            progress: AuctionSettlementProgress {decisionHash: 0, sellerAmount: 0, treasuryAmount: 0, buyerAmount: 0, bouncedMask: 0}.toCell(),
        }.toCell(),
        parties: AuctionParties {seller, nft: nft.address, manager}.toCell(),
        terms: AuctionTerms {auctionId: 123, opening: grams("1"), buyNow: grams("5"), minStep: grams("0.01"), reserve: grams("0.2"), stepBps: 500, feeBps, duration: 604800, extension: 3600}.toCell(),
        bids: [], state: 0, paused: true, quarantined: false, startedAt: 0, endsAt: 0, leading: 0, locked: 0,
    };
    val state: ContractState = {code: build("NFTAuctionV1"), data: storage.toCell()};
    val dest = AutoDeployAddress {workchain: 0, stateInit: state};
    val auction = dest.calculateAddress();
    expect(net.send(manager, createMessage({bounce: false, value: grams("1"), dest}))).toHaveSuccessfulDeploy({to: auction});
    val deposit = nft.sendNftTransfer(seller, 123, auction, seller, null, grams("0.01"), beginCell().endCell().beginParse(), {value: grams("0.1")});
    expect(deposit).toHaveSuccessfulTx({from: nft.address, to: auction});
    expect(nft.owner()).toEqual(auction);
    expect(net.runGetMethod<uint8>(auction, "auctionState")).toEqual(1);
    return (auction, seller, manager, nft, k0, k1, k2);
}
get fun `test isolated NFT auction start extension refund buy-now and custody callback`() {
    val (a, seller, manager, nft, _, _, _) = auctionTestSetup();
    val alice = testing.treasury("auctionAlice").address;
    val bob = testing.treasury("auctionBob").address;
    val first = AuctionPlaceBid {bidId: 1, principal: grams("1"), buyNow: false}.toCell();
    expect(auctionTestSend(alice, a, first, grams("1.2"))).toHaveFailedTx({to: a, exitCode: 904});
    expect(auctionTestSend(alice, a, AuctionSetPaused {paused: false}.toCell(), grams("0.05"))).toHaveFailedTx({to: a, exitCode: 903});
    expect(auctionTestSend(manager, a, AuctionSetPaused {paused: false}.toCell(), grams("0.05"))).toHaveSuccessfulTx({to: a});
    expect(net.runGetMethod<uint64>(a, "auctionEndsAt")).toEqual(0);
    expect(auctionTestSend(seller, a, first, grams("1.2"))).toHaveFailedTx({to: a, exitCode: 905});
    expect(auctionTestSend(alice, a, first, grams("1.2"))).toHaveSuccessfulTx({to: a});
    expect(net.runGetMethod<uint64>(a, "auctionEndsAt")).toEqual(1700604800);
    expect(auctionTestSend(alice, a, first, grams("1.2"))).toHaveFailedTx({to: a, exitCode: 907});
    expect(auctionTestSend(seller, a, AuctionCancel {}.toCell(), grams("0.2"))).toHaveFailedTx({to: a, exitCode: 913});
    val low = AuctionPlaceBid {bidId: 2, principal: grams("1.049999999"), buyNow: false}.toCell();
    expect(auctionTestSend(bob, a, low, grams("1.249999999"))).toHaveFailedTx({to: a, exitCode: 909});
    testing.setNow(1700604700);
    val next = AuctionPlaceBid {bidId: 2, principal: grams("1.05"), buyNow: false}.toCell();
    expect(auctionTestSend(bob, a, next, grams("1.25"))).toHaveSuccessfulTx({to: a});
    expect(net.runGetMethod<uint64>(a, "auctionEndsAt")).toEqual(1700608300);
    expect(net.runGetMethod<coins>(a, "auctionLocked")).toEqual(grams("2.45"));
    val refund = AuctionDispatchRefund {bidId: 1}.toCell();
    val result = auctionTestSend(manager, a, refund, grams("0.1"));
    expect(result).toHaveSuccessfulTx({from: a, to: alice});
    expect(net.runGetMethod<coins>(a, "auctionLocked")).toEqual(grams("1.25"));
    expect(auctionTestSend(manager, a, refund, grams("0.1"))).toHaveFailedTx({to: a, exitCode: 911});
    val buy = AuctionPlaceBid {bidId: 3, principal: grams("5"), buyNow: true}.toCell();
    expect(auctionTestSend(alice, a, buy, grams("5.2"))).toHaveSuccessfulTx({to: a});
    expect(net.runGetMethod<uint8>(a, "auctionState")).toEqual(3);
    expect(auctionTestSend(bob, a, AuctionPlaceBid {bidId: 4, principal: grams("6"), buyNow: false}.toCell(), grams("6.2"))).toHaveFailedTx({to: a, exitCode: 904});
    expect(auctionTestSend(manager, a, AuctionFinalize {}.toCell(), grams("0.2"))).toHaveSuccessfulTx({to: a});
    expect(nft.owner()).toEqual(alice);
    expect(net.runGetMethod<uint8>(a, "auctionState")).toEqual(5);
    expect(net.runGetMethod<coins>(a, "auctionLocked")).toEqual(grams("6.45"));
    expect(auctionTestSend(manager, a, AuctionFinalize {}.toCell(), grams("0.2"))).toHaveFailedTx({to: a, exitCode: 912});
}
get fun `test auction seller returns NFT before first bid only`() {
    val (a, seller, _, nft, _, _, _) = auctionTestSetup();
    expect(auctionTestSend(seller, a, AuctionCancel {}.toCell(), grams("0.2"))).toHaveSuccessfulTx({to: a});
    expect(nft.owner()).toEqual(seller);
    expect(net.runGetMethod<uint8>(a, "auctionState")).toEqual(7);
}
get fun `test auction deadline and self outbid`() {
    val (a, _, manager, nft, _, _, _) = auctionTestSetup();
    val alice = testing.treasury("auctionDeadlineAlice").address;
    expect(auctionTestSend(manager, a, AuctionSetPaused {paused: false}.toCell(), grams("0.05"))).toHaveSuccessfulTx({to: a});
    expect(auctionTestSend(alice, a, AuctionPlaceBid {bidId: 1, principal: grams("1"), buyNow: false}.toCell(), grams("1.2"))).toHaveSuccessfulTx({to: a});
    expect(auctionTestSend(alice, a, AuctionPlaceBid {bidId: 2, principal: grams("1.05"), buyNow: false}.toCell(), grams("1.25"))).toHaveSuccessfulTx({to: a});
    expect(auctionTestSend(manager, a, AuctionFinalize {}.toCell(), grams("0.2"))).toHaveFailedTx({to: a, exitCode: 912});
    testing.setNow(1700604800);
    expect(auctionTestSend(alice, a, AuctionPlaceBid {bidId: 3, principal: grams("2"), buyNow: false}.toCell(), grams("2.2"))).toHaveFailedTx({to: a, exitCode: 906});
    expect(auctionTestSend(manager, a, AuctionDispatchRefund {bidId: 1}.toCell(), grams("0.1"))).toHaveSuccessfulTx({from: a, to: alice});
    expect(auctionTestSend(manager, a, AuctionFinalize {}.toCell(), grams("0.2"))).toHaveSuccessfulTx({to: a});
    expect(nft.owner()).toEqual(alice);
}

fun auctionSigned(statement: cell, k0: KeyPair, k1: KeyPair, k2: KeyPair?): cell {
    var signatures: map<uint8, cell> = [];
    signatures.set(0, beginCell().storeSlice(crypto.sign(k0.privateKey, statement)).endCell());
    signatures.set(1, beginCell().storeSlice(crypto.sign(k1.privateKey, statement)).endCell());
    if (k2 != null) { signatures.set(2, beginCell().storeSlice(crypto.sign(k2.privateKey, statement)).endCell()); }
    return AuctionResolve {statement, signatures: AuctionSettlementSignatures {signatures}.toCell()}.toCell();
}
fun auctionDecision(a: address, bidId: uint64, costs: coins, expiresAt: uint64): cell {
    return AuctionSettlementDecision {domain: 0x41555331, networkGlobalId: -3, auction: a, auctionId: 123, bidId, evidenceHash: 456, costs, expiresAt}.toCell();
}
get fun `test auction settlement quorum delivery gate exact split and old bid isolation`() {
    val (a, seller, manager, nft, k0, k1, k2) = auctionTestSetup(100);
    val alice = testing.treasury("auctionSettlementAlice").address;
    val bob = testing.treasury("auctionSettlementBob").address;
    val treasury = testing.treasury("auctionTreasury").address;
    expect(auctionTestSend(manager, a, AuctionSetPaused {paused: false}.toCell(), grams("0.05"))).toHaveSuccessfulTx({to: a});
    expect(auctionTestSend(alice, a, AuctionPlaceBid {bidId: 1, principal: grams("1"), buyNow: false}.toCell(), grams("1.2"))).toHaveSuccessfulTx({to: a});
    expect(auctionTestSend(bob, a, AuctionPlaceBid {bidId: 2, principal: grams("5"), buyNow: true}.toCell(), grams("5.2"))).toHaveSuccessfulTx({to: a});
    val d = auctionDecision(a, 2, grams("0.01"), 1700000600);
    val signed = auctionSigned(d, k0, k1, k2);
    expect(auctionTestSend(manager, a, signed, grams("0.2"))).toHaveFailedTx({to: a, exitCode: 915});
    expect(auctionTestSend(manager, a, AuctionFinalize {}.toCell(), grams("0.2"))).toHaveSuccessfulTx({to: a});
    expect(nft.owner()).toEqual(bob);
    expect(auctionTestSend(manager, a, auctionSigned(d, k0, k1, null), grams("0.2"))).toHaveFailedTx({to: a, exitCode: 914});
    val wrong = auctionDecision(a, 1, grams("0.01"), 1700000600);
    expect(auctionTestSend(manager, a, auctionSigned(wrong, k0, k1, k2), grams("0.2"))).toHaveFailedTx({to: a, exitCode: 916});
    val excess = auctionDecision(a, 2, grams("0.200000001"), 1700000600);
    expect(auctionTestSend(manager, a, auctionSigned(excess, k0, k1, k2), grams("0.2"))).toHaveFailedTx({to: a, exitCode: 916});
    val expired = auctionDecision(a, 2, 0, 1699999999);
    expect(auctionTestSend(manager, a, auctionSigned(expired, k0, k1, k2), grams("0.2"))).toHaveFailedTx({to: a, exitCode: 916});
    val result = auctionTestSend(manager, a, signed, grams("0.2"));
    expect(result).toHaveSuccessfulTx({from: a, to: seller});
    expect(result).toHaveSuccessfulTx({from: a, to: treasury});
    expect(result).toHaveSuccessfulTx({from: a, to: bob});
    val progress = net.runGetMethod<AuctionSettlementProgress>(a, "auctionSettlementProgress");
    expect(progress.sellerAmount).toEqual(grams("4.95"));
    expect(progress.treasuryAmount).toEqual(grams("0.06"));
    expect(progress.buyerAmount).toEqual(grams("0.19"));
    expect(net.runGetMethod<uint8>(a, "auctionState")).toEqual(9);
    expect(net.runGetMethod<coins>(a, "auctionLocked")).toEqual(grams("1.2"));
    expect(auctionTestSend(manager, a, signed, grams("0.2"))).toHaveFailedTx({to: a, exitCode: 915});
    expect(auctionTestSend(manager, a, AuctionDispatchRefund {bidId: 1}.toCell(), grams("0.1"))).toHaveSuccessfulTx({from: a, to: alice});
    expect(net.runGetMethod<coins>(a, "auctionLocked")).toEqual(0);
}
get fun `test auction zero fee zero costs sends full seller principal and reserve`() {
    val (a, seller, manager, _, k0, k1, k2) = auctionTestSetup();
    val buyer = testing.treasury("auctionZeroFeeBuyer").address;
    expect(auctionTestSend(manager, a, AuctionSetPaused {paused: false}.toCell(), grams("0.05"))).toHaveSuccessfulTx({to: a});
    expect(auctionTestSend(buyer, a, AuctionPlaceBid {bidId: 1, principal: grams("5"), buyNow: true}.toCell(), grams("5.2"))).toHaveSuccessfulTx({to: a});
    expect(auctionTestSend(manager, a, AuctionFinalize {}.toCell(), grams("0.2"))).toHaveSuccessfulTx({to: a});
    val result = auctionTestSend(manager, a, auctionSigned(auctionDecision(a, 1, 0, 1700000600), k0, k1, k2), grams("0.2"));
    expect(result).toHaveSuccessfulTx({from: a, to: seller});
    expect(result).toHaveSuccessfulTx({from: a, to: buyer});
    val progress = net.runGetMethod<AuctionSettlementProgress>(a, "auctionSettlementProgress");
    expect(progress.sellerAmount).toEqual(grams("5"));
    expect(progress.treasuryAmount).toEqual(0);
    expect(progress.buyerAmount).toEqual(grams("0.2"));
    expect(net.runGetMethod<coins>(a, "auctionLocked")).toEqual(0);
}
