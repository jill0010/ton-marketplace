// Offline StateInit cross-check, or one explicitly approved Testnet deployment.
// Invoke the broadcast branch ONLY with --net testnet --tonconnect.
import "@acton/build"
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/NFTAuctionV1"
import "@contracts/MockNFTItem"

fun main() {
    assert ((env<int>("AUCTION_DEPLOY_NETWORK") ?? 0) == -3) throw 950;
    val kind = env<int>("AUCTION_DEPLOY_KIND") ?? 0;
    assert (kind == 1 || kind == 2) throw 950;
    val data = env<cell>("AUCTION_DEPLOY_DATA")!;
    val expected = env<address>("AUCTION_DEPLOY_ADDRESS")!;
    val owner = env<address>("AUCTION_DEPLOY_WALLET")!;
    val code = kind == 1 ? build("MockNFTItem") : build("NFTAuctionV1");
    assert (code.hash() == env<int>("AUCTION_DEPLOY_CODE_HASH")! && data.hash() == env<int>("AUCTION_DEPLOY_DATA_HASH")!) throw 951;
    val init: ContractState = {code, data};
    val dest = AutoDeployAddress {workchain: 0, stateInit: init};
    assert (dest.calculateAddress() == expected) throw 951;
    if (kind == 1) {
        assert (MockNFTItemStorage.fromCell(data).owner == owner) throw 952;
    } else {
        val s = AuctionStorage.fromCell(data);
        val t = s.terms.load();
        val p = s.parties.load();
        assert (s.state == 0 && s.paused && !s.quarantined && s.leading == 0 && s.locked == 0 && p.manager == owner &&
            t.auctionId == env<int>("AUCTION_DEPLOY_ID")! && t.feeBps == 0 && t.reserve == grams("0.2") &&
            t.opening == grams("0.5") && t.buyNow == grams("1") && s.settlement.load().config.load().networkGlobalId == -3) throw 952;
    }
    if (!(env<bool>("AUCTION_DEPLOY_APPROVED") ?? false)) {
        println("AUCTION_DEPLOY_STATEINIT_MATCHED: true");
        return;
    }
    val wallet = scripts.wallet("deployer");
    assert (wallet.address == owner) throw 953;
    val amount = kind == 1 ? grams("0.1") : grams("1");
    val result = net.send(wallet.address,createMessage({bounce:false,value:amount,dest}));
    assert (result.waitForFirstTransaction() != null) throw 954;
    println("AUCTION_DEPLOY_SUBMISSION_OBSERVED: true");
}
