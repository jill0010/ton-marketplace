import "@acton/build"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/NFTAuctionV1"
import "@wrappers/MockNFTItem.gen"

fun auctionTestSend(from: address, to: address, body: cell, value: coins): SendResultList {
    return net.send(from, createMessage({bounce: BounceMode.RichBounce, value, dest: to, body}));
}
fun auctionTestSetup(): (address, address, address, MockNFTItem) {
    testing.setNow(1700000000);
    val seller = testing.treasury("auctionSeller").address;
    val operator = testing.treasury("auctionOperator").address;
    val nft = MockNFTItem.fromStorage({owner: seller});
    expect(nft.deploy(seller, {value: grams("0.1")})).toHaveSuccessfulDeploy({to: nft.address});
    val storage = AuctionStorage {
        parties: AuctionParties {seller, nft: nft.address, operator}.toCell(),
        terms: AuctionTerms {auctionId: 123, opening: grams("1"), buyNow: grams("5"), minStep: grams("0.01"), reserve: grams("0.2"), stepBps: 500, feeBps: 0, duration: 604800, extension: 3600}.toCell(),
        bids: [], state: 0, paused: true, quarantined: false, startedAt: 0, endsAt: 0, leading: 0, locked: 0,
    };
    val state: ContractState = {code: build("NFTAuctionV1"), data: storage.toCell()};
    val dest = AutoDeployAddress {workchain: 0, stateInit: state};
    val auction = dest.calculateAddress();
    expect(net.send(operator, createMessage({bounce: false, value: grams("1"), dest}))).toHaveSuccessfulDeploy({to: auction});
    val deposit = nft.sendNftTransfer(seller, 123, auction, seller, null, grams("0.01"), beginCell().endCell().beginParse(), {value: grams("0.1")});
    expect(deposit).toHaveSuccessfulTx({from: nft.address, to: auction});
    expect(nft.owner()).toEqual(auction);
    expect(net.runGetMethod<uint8>(auction, "auctionState")).toEqual(1);
    return (auction, seller, operator, nft);
}
get fun `test isolated NFT auction start extension refund buy-now and custody callback`() {
    val (a, seller, operator, nft) = auctionTestSetup();
    val alice = testing.treasury("auctionAlice").address;
    val bob = testing.treasury("auctionBob").address;
    val first = AuctionPlaceBid {bidId: 1, principal: grams("1"), buyNow: false}.toCell();
    expect(auctionTestSend(alice, a, first, grams("1.2"))).toHaveFailedTx({to: a, exitCode: 904});
    expect(auctionTestSend(alice, a, AuctionSetPaused {paused: false}.toCell(), grams("0.05"))).toHaveFailedTx({to: a, exitCode: 903});
    expect(auctionTestSend(operator, a, AuctionSetPaused {paused: false}.toCell(), grams("0.05"))).toHaveSuccessfulTx({to: a});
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
    val result = auctionTestSend(operator, a, refund, grams("0.1"));
    expect(result).toHaveSuccessfulTx({from: a, to: alice});
    expect(net.runGetMethod<coins>(a, "auctionLocked")).toEqual(grams("1.25"));
    expect(auctionTestSend(operator, a, refund, grams("0.1"))).toHaveFailedTx({to: a, exitCode: 911});
    val buy = AuctionPlaceBid {bidId: 3, principal: grams("5"), buyNow: true}.toCell();
    expect(auctionTestSend(alice, a, buy, grams("5.2"))).toHaveSuccessfulTx({to: a});
    expect(net.runGetMethod<uint8>(a, "auctionState")).toEqual(3);
    expect(auctionTestSend(bob, a, AuctionPlaceBid {bidId: 4, principal: grams("6"), buyNow: false}.toCell(), grams("6.2"))).toHaveFailedTx({to: a, exitCode: 904});
    expect(auctionTestSend(operator, a, AuctionFinalize {}.toCell(), grams("0.2"))).toHaveSuccessfulTx({to: a});
    expect(nft.owner()).toEqual(alice);
    expect(net.runGetMethod<uint8>(a, "auctionState")).toEqual(5);
    expect(net.runGetMethod<coins>(a, "auctionLocked")).toEqual(grams("6.45"));
    expect(auctionTestSend(operator, a, AuctionFinalize {}.toCell(), grams("0.2"))).toHaveFailedTx({to: a, exitCode: 912});
}
get fun `test auction seller returns NFT before first bid only`() {
    val (a, seller, _, nft) = auctionTestSetup();
    expect(auctionTestSend(seller, a, AuctionCancel {}.toCell(), grams("0.2"))).toHaveSuccessfulTx({to: a});
    expect(nft.owner()).toEqual(seller);
    expect(net.runGetMethod<uint8>(a, "auctionState")).toEqual(7);
}
get fun `test auction deadline and self outbid`() {
    val (a, _, operator, nft) = auctionTestSetup();
    val alice = testing.treasury("auctionDeadlineAlice").address;
    expect(auctionTestSend(operator, a, AuctionSetPaused {paused: false}.toCell(), grams("0.05"))).toHaveSuccessfulTx({to: a});
    expect(auctionTestSend(alice, a, AuctionPlaceBid {bidId: 1, principal: grams("1"), buyNow: false}.toCell(), grams("1.2"))).toHaveSuccessfulTx({to: a});
    expect(auctionTestSend(alice, a, AuctionPlaceBid {bidId: 2, principal: grams("1.05"), buyNow: false}.toCell(), grams("1.25"))).toHaveSuccessfulTx({to: a});
    expect(auctionTestSend(operator, a, AuctionFinalize {}.toCell(), grams("0.2"))).toHaveFailedTx({to: a, exitCode: 912});
    testing.setNow(1700604800);
    expect(auctionTestSend(alice, a, AuctionPlaceBid {bidId: 3, principal: grams("2"), buyNow: false}.toCell(), grams("2.2"))).toHaveFailedTx({to: a, exitCode: 906});
    expect(auctionTestSend(operator, a, AuctionDispatchRefund {bidId: 1}.toCell(), grams("0.1"))).toHaveSuccessfulTx({from: a, to: alice});
    expect(auctionTestSend(operator, a, AuctionFinalize {}.toCell(), grams("0.2"))).toHaveSuccessfulTx({to: a});
    expect(nft.owner()).toEqual(alice);
}
