import "types"
import "@stdlib/tvm-lowlevel"

// Integer nanoton bound; avoid the compiler grams() literal conversion overflow.
const AUCTION_MAX_PRINCIPAL_NANO = 1000000000000000000

// Independent experimental per-NFT auction. Not a deployable production release.
// The factory/official collection verification and finalized payout attestation
// must be implemented and reviewed before any real asset is accepted.
struct AuctionParties {
    seller: address
    nft: address
    manager: address
}
struct AuctionTerms {
    auctionId: uint64
    opening: coins
    buyNow: coins
    minStep: coins
    reserve: coins
    stepBps: uint16
    feeBps: uint16
    duration: uint32
    extension: uint32
}
struct AuctionBidRecord {
    payer: address
    principal: coins
    reserve: coins
    // 0 leading/winner, 1 refund due, 2 refund dispatched, 3 bounced/quarantined, 4 winner settlement dispatched
    status: uint8
}
// Immutable settlement authority, isolated from the listing manager.
struct AuctionSettlementConfig {
    treasury: address
    networkGlobalId: int32
    keys: map<uint8, uint256>
}
struct AuctionSettlementProgress {
    decisionHash: uint256
    sellerAmount: coins
    treasuryAmount: coins
    buyerAmount: coins
    bouncedMask: uint8
}
struct AuctionSettlementDecision {
    domain: uint32
    networkGlobalId: int32
    auction: address
    auctionId: uint64
    bidId: uint64
    evidenceHash: uint256
    costs: coins
    expiresAt: uint64
}
struct AuctionSettlementSignatures {
    signatures: map<uint8, cell>
}
struct AuctionSettlementState {
    config: Cell<AuctionSettlementConfig>
    progress: Cell<AuctionSettlementProgress>
}
struct AuctionStorage {
    parties: Cell<AuctionParties>
    terms: Cell<AuctionTerms>
    bids: map<uint64, Cell<AuctionBidRecord>>
    settlement: Cell<AuctionSettlementState>
    // 0 awaiting custody, 1 awaiting first bid, 2 active, 3 ended,
    // 4 winner NFT dispatched, 5 NFT callback observed (NOT settlement),
    // 6 seller return dispatched, 7 return callback observed, 8 NFT bounce.
    // 9 settlement dispatched (not finalized), 10 settlement bounce quarantine.
    state: uint8
    paused: bool
    quarantined: bool
    startedAt: uint64
    endsAt: uint64
    leading: uint64
    locked: coins
}
struct (0x41554301) AuctionSetPaused { paused: bool }
struct (0x41554302) AuctionPlaceBid {
    bidId: uint64
    principal: coins
    buyNow: bool
}
struct (0x41554303) AuctionFinalize {}
struct (0x41554304) AuctionCancel {}
struct (0x41554305) AuctionDispatchRefund { bidId: uint64 }
struct (0x41554306) AuctionRefundPayment { bidId: uint64 }
struct (0x41554307) AuctionResolve {
    statement: cell
    signatures: Cell<AuctionSettlementSignatures>
}
struct (0x41554308) AuctionSettlementPayment {
    auctionId: uint64
    decisionHash: uint256
    kind: uint8
}
type AuctionMessage = AuctionResolve | AuctionSetPaused | AuctionPlaceBid | AuctionFinalize | AuctionCancel | AuctionDispatchRefund | NftOwnershipAssigned | NftExcesses

contract NFTAuctionV1 {
    author: "Freegment"
    version: "0.1.0"
    description: "Isolated auction candidate, not released"
    storage: AuctionStorage
    incomingMessages: AuctionMessage
}
fun AuctionStorage.load(): AuctionStorage { return AuctionStorage.fromCell(contract.getData()); }
fun AuctionStorage.save(self) { contract.setData(self.toCell()); }
fun auctionMinimum(s: AuctionStorage): coins {
    val t = s.terms.load();
    if (s.leading == 0) { return t.opening; }
    val high = s.bids.get(s.leading).loadValue().load().principal;
    var step = (high * t.stepBps + 9999) / 10000;
    if (step < t.minStep) { step = t.minStep; }
    return (high + step) as coins;
}
fun auctionSendNFT(nft: address, recipient: address, queryId: uint64) {
    createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.1"),
        dest: nft,
        body: NftTransfer {
            queryId,
            newOwner: recipient,
            responseDestination: contract.getAddress(),
            customPayload: null,
            forwardAmount: 0,
            forwardPayload: beginCell().storeUint(0, 1).endCell().beginParse(),
        },
    }).send(SEND_MODE_PAY_FEES_SEPARATELY);
}
fun auctionCheckKeys(keys: map<uint8, uint256>) {
    val a = keys.get(0);
    val b = keys.get(1);
    val c = keys.get(2);
    assert (a.isFound && b.isFound && c.isFound) throw 914;
    val ka = a.loadValue();
    val kb = b.loadValue();
    val kc = c.loadValue();
    assert (ka != 0 && kb != 0 && kc != 0 && ka != kb && ka != kc && kb != kc) throw 914;
}
fun auctionVerifySignatures(hash: uint256, keys: map<uint8, uint256>, signatures: map<uint8, cell>) {
    auctionCheckKeys(keys);
    var i: uint8 = 0;
    while (i < 3) {
        val key = keys.get(i);
        val signature = signatures.get(i);
        assert (key.isFound && signature.isFound) throw 914;
        val bytes = signature.loadValue().beginParse();
        assert (bytes.remainingBitsCount() == 512 && bytes.remainingRefsCount() == 0) throw 914;
        assert (isSignatureValid(hash, bytes, key.loadValue())) throw 914;
        i += 1;
    }
}
fun auctionSendSettlement(dest: address, amount: coins, auctionId: uint64, hash: uint256, kind: uint8) {
    if (amount > 0) {
        createMessage({
            bounce: BounceMode.RichBounce,
            value: amount,
            dest,
            body: AuctionSettlementPayment {auctionId, decisionHash: hash, kind},
        }).send(SEND_MODE_PAY_FEES_SEPARATELY);
    }
}
fun onInternalMessage(in: InMessage) {
    if (in.body.isEmpty()) { return; }
    val msg = lazy AuctionMessage.fromSlice(in.body);
    var s = AuctionStorage.load();
    val p = s.parties.load();
    val t = s.terms.load();
    assert (p.seller != p.nft && p.manager != p.nft && p.nft != contract.getAddress() && p.seller != contract.getAddress()) throw 901;
    assert (t.auctionId > 0 && t.auctionId < 9223372036854775807 && t.opening > 0 && t.opening <= AUCTION_MAX_PRINCIPAL_NANO && t.minStep > 0 && t.minStep <= AUCTION_MAX_PRINCIPAL_NANO) throw 901;
    assert (t.buyNow == 0 || (t.buyNow > t.opening && t.buyNow <= AUCTION_MAX_PRINCIPAL_NANO)) throw 901;
    assert (t.stepBps > 0 && t.stepBps <= 10000 && t.feeBps <= 500 && t.reserve == grams("0.2") && t.duration > 0 && t.extension > 0 && t.extension <= t.duration) throw 901;
    val settlementConfig = s.settlement.load().config.load();
    // Testnet-labelled candidate only. This is not a runtime network check.
    assert (settlementConfig.networkGlobalId == -3 && settlementConfig.treasury != contract.getAddress() && settlementConfig.treasury != p.nft) throw 901;
    match (msg) {
        NftOwnershipAssigned => {
            assert (in.senderAddress == p.nft && msg.prevOwner == p.seller && msg.queryId == t.auctionId && s.state == 0) throw 902;
            s.state = 1;
            s.save();
        }
        AuctionSetPaused => {
            assert (in.senderAddress == p.manager) throw 903;
            assert (msg.paused || !s.quarantined) throw 903;
            if (!msg.paused) { auctionCheckKeys(settlementConfig.keys); }
            s.paused = msg.paused;
            s.save();
        }
        AuctionPlaceBid => {
            assert (!s.paused && !s.quarantined && (s.state == 1 || s.state == 2)) throw 904;
            assert (in.senderAddress != p.seller && in.senderAddress != p.nft && in.senderAddress != contract.getAddress()) throw 905;
            val now = blockchain.now();
            assert (s.state != 2 || now < s.endsAt) throw 906;
            // A monotonically increasing on-chain slot prevents replay. Racing
            // stale quotes bounce rather than silently changing the bid.
            assert (msg.bidId == s.leading + 1 && msg.bidId > 0 && !s.bids.get(msg.bidId).isFound) throw 907;
            assert (msg.principal > 0 && msg.principal <= AUCTION_MAX_PRINCIPAL_NANO && in.valueCoins == msg.principal + t.reserve) throw 908;
            if (msg.buyNow) {
                assert (t.buyNow > 0 && msg.principal == t.buyNow) throw 909;
            } else {
                assert (msg.principal >= auctionMinimum(s)) throw 909;
                assert (t.buyNow == 0 || msg.principal < t.buyNow) throw 909;
            }
            // The manager must prefund execution costs; principal and all
            // reserves stay segregated. No reserve deduction in this candidate.
            assert (contract.getOriginalBalance() >= s.locked + in.valueCoins + grams("0.1")) throw 910;
            if (s.leading > 0) {
                var old = s.bids.get(s.leading).loadValue().load();
                assert (old.status == 0) throw 907;
                old.status = 1;
                s.bids.set(s.leading, old.toCell());
            } else {
                s.startedAt = now;
                s.endsAt = now + t.duration;
            }
            s.bids.set(msg.bidId, AuctionBidRecord { payer: in.senderAddress, principal: msg.principal, reserve: t.reserve, status: 0 }.toCell());
            s.leading = msg.bidId;
            s.locked += in.valueCoins;
            if (msg.buyNow) {
                s.state = 3;
                s.endsAt = now;
            } else {
                s.state = 2;
                if (s.endsAt - now < t.extension) { s.endsAt = now + t.extension; }
            }
            s.save();
        }
        AuctionDispatchRefund => {
            // Permissionless keeper call; beneficiary and amount cannot be overridden.
            val entry = s.bids.get(msg.bidId);
            assert (entry.isFound) throw 907;
            var record = entry.loadValue().load();
            assert (record.status == 1 && msg.bidId != s.leading) throw 911;
            val amount = record.principal + record.reserve;
            assert (in.valueCoins >= grams("0.05") && s.locked >= amount && contract.getOriginalBalance() >= s.locked + grams("0.1")) throw 910;
            record.status = 2;
            s.bids.set(msg.bidId, record.toCell());
            s.locked -= amount;
            s.save();
            createMessage({
                bounce: BounceMode.RichBounce,
                value: amount,
                dest: record.payer,
                body: AuctionRefundPayment { bidId: msg.bidId },
            }).send(SEND_MODE_PAY_FEES_SEPARATELY);
        }
        AuctionFinalize => {
            assert (!s.paused && !s.quarantined && s.leading > 0 && (s.state == 3 || (s.state == 2 && blockchain.now() >= s.endsAt))) throw 912;
            assert (in.valueCoins >= grams("0.15") && contract.getOriginalBalance() >= s.locked + grams("0.25")) throw 910;
            val winner = s.bids.get(s.leading).loadValue().load();
            s.state = 4;
            s.save();
            auctionSendNFT(p.nft, winner.payer, t.auctionId + 1);
        }
        AuctionCancel => {
            assert (in.senderAddress == p.seller && s.state == 1 && s.leading == 0 && !s.quarantined) throw 913;
            assert (in.valueCoins >= grams("0.15") && contract.getOriginalBalance() >= grams("0.25")) throw 910;
            s.state = 6;
            s.save();
            auctionSendNFT(p.nft, p.seller, t.auctionId + 1);
        }
        AuctionResolve => {
            // A callback is only a prerequisite, never proof of finalized delivery.
            // Independent validators must verify finalized ownership and transfer
            // receipts off chain before signing. No manager-only settlement.
            assert (s.state == 5 && !s.paused && !s.quarantined && s.leading > 0) throw 915;
            val d = AuctionSettlementDecision.fromCell(msg.statement);
            val hash = msg.statement.hash();
            assert (d.domain == 0x41555331 && d.networkGlobalId == settlementConfig.networkGlobalId && d.auction == contract.getAddress() && d.auctionId == t.auctionId && d.bidId == s.leading && d.evidenceHash != 0) throw 916;
            assert (d.expiresAt >= blockchain.now() && d.expiresAt <= blockchain.now() + 900) throw 916;
            var winner = s.bids.get(s.leading).loadValue().load();
            assert (winner.status == 0 && d.costs <= winner.reserve) throw 916;
            auctionVerifySignatures(hash, settlementConfig.keys, msg.signatures.load().signatures);
            val total = winner.principal + winner.reserve;
            assert (in.valueCoins >= grams("0.1") && s.locked >= total && contract.getOriginalBalance() >= s.locked + grams("0.25")) throw 910;
            val fee = (winner.principal * t.feeBps / 10000) as coins;
            val sellerAmount = winner.principal - fee;
            val treasuryAmount = fee + d.costs;
            val buyerAmount = winner.reserve - d.costs;
            var st = s.settlement.load();
            st.progress = AuctionSettlementProgress {decisionHash: hash, sellerAmount, treasuryAmount, buyerAmount, bouncedMask: 0}.toCell();
            s.settlement = st.toCell();
            // Preserve each other bid's liability. State 9 is dispatch, not receipt.
            s.locked -= total;
            winner.status = 4;
            s.bids.set(s.leading, winner.toCell());
            s.state = 9;
            s.save();
            auctionSendSettlement(p.seller, sellerAmount, t.auctionId, hash, 1);
            auctionSendSettlement(settlementConfig.treasury, treasuryAmount, t.auctionId, hash, 2);
            auctionSendSettlement(winner.payer, buyerAmount, t.auctionId, hash, 3);
        }
        NftExcesses => {
            assert (in.senderAddress == p.nft && msg.queryId == t.auctionId + 1 && (s.state == 4 || s.state == 6)) throw 902;
            if (s.state == 4) { s.state = 5; } else { s.state = 7; }
            // An excess callback alone cannot release winning principal.
            s.save();
        }
    }
}
fun onBouncedMessage(in: InMessageBounced) {
    if (in.bouncedBody.remainingBitsCount() < 32 || in.bouncedBody.preloadUint(32) != 0xfffffffe) { return; }
    var s = AuctionStorage.load();
    try {
        val rich = lazy RichBounceBody.fromSlice(in.bouncedBody);
        val original = rich.originalBody.beginParse();
        if (original.remainingBitsCount() < 32) { return; }
        val op = original.preloadUint(32);
        if (op == 0x41554306) {
            val payment = AuctionRefundPayment.fromCell(rich.originalBody);
            val entry = s.bids.get(payment.bidId);
            if (!entry.isFound) { return; }
            var record = entry.loadValue().load();
            if (record.status != 2 || record.payer != in.senderAddress) { return; }
            record.status = 3;
            s.bids.set(payment.bidId, record.toCell());
            s.locked += record.principal + record.reserve;
            s.quarantined = true;
            s.paused = true;
            s.save();
        } else if (op == 0x41554308) {
            if (s.state != 9 && s.state != 10) { return; }
            val sent = AuctionSettlementPayment.fromCell(rich.originalBody);
            var st = s.settlement.load();
            var progress = st.progress.load();
            if (sent.auctionId != s.terms.load().auctionId || sent.decisionHash != progress.decisionHash) { return; }
            val p = s.parties.load();
            val winner = s.bids.get(s.leading).loadValue().load();
            var amount: coins = 0;
            var bit: uint8 = 0;
            if (sent.kind == 1 && in.senderAddress == p.seller) {
                amount = progress.sellerAmount;
                bit = 1;
            } else if (sent.kind == 2 && in.senderAddress == st.config.load().treasury) {
                amount = progress.treasuryAmount;
                bit = 2;
            } else if (sent.kind == 3 && in.senderAddress == winner.payer) {
                amount = progress.buyerAmount;
                bit = 4;
            }
            if (amount == 0 || (progress.bouncedMask & bit) != 0) { return; }
            progress.bouncedMask = (progress.bouncedMask | bit) as uint8;
            st.progress = progress.toCell();
            s.settlement = st.toCell();
            s.locked += amount;
            s.state = 10;
            s.paused = true;
            s.quarantined = true;
            s.save();
        } else if (op == 0x5fcc3d14) {
            val sent = NftTransfer.fromCell(rich.originalBody);
            if (in.senderAddress == s.parties.load().nft && sent.queryId == s.terms.load().auctionId + 1 && (s.state == 4 || s.state == 6)) {
                s.state = 8;
                s.quarantined = true;
                s.paused = true;
                s.save();
            }
        }
    } catch {}
}
get fun auctionState(): uint8 { return AuctionStorage.load().state; }
get fun auctionLeading(): uint64 { return AuctionStorage.load().leading; }
get fun auctionEndsAt(): uint64 { return AuctionStorage.load().endsAt; }
get fun auctionLocked(): coins { return AuctionStorage.load().locked; }
get fun auctionNextMinimum(): coins { return auctionMinimum(AuctionStorage.load()); }
get fun auctionBidStatus(id: uint64): uint8 {
    val r = AuctionStorage.load().bids.get(id);
    if (!r.isFound) { return 255; }
    return r.loadValue().load().status;
}

get fun auctionSettlementProgress(): AuctionSettlementProgress { return AuctionStorage.load().settlement.load().progress.load(); }

 // Read-only getters for a future authenticated snapshot adapter.
get fun auctionParties(): AuctionParties { return AuctionStorage.load().parties.load(); }
get fun auctionTerms(): AuctionTerms { return AuctionStorage.load().terms.load(); }
get fun auctionPaused(): bool { return AuctionStorage.load().paused; }
get fun auctionQuarantined(): bool { return AuctionStorage.load().quarantined; }
get fun auctionBid(id: uint64): AuctionBidRecord? {
    val entry = AuctionStorage.load().bids.get(id);
    if (!entry.isFound) { return null; }
    return entry.loadValue().load();
}
