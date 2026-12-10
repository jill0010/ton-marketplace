import "@stdlib/tvm-lowlevel"

// Independent per-order candidate. No deployment or production release in this change.
// TON authenticates the three signatures, not Telegram's off-chain ownership itself.
const CHANNEL_DECISION_DOMAIN = 0x43484431

struct ChannelEscrowParties {
    buyer: address
    seller: address
    treasury: address
}

struct ChannelEscrowTerms {
    orderId: uint128
    recipientCommitment: uint256
    price: coins
    reserve: coins
    feeBps: uint16
    payUntil: uint64
    networkGlobalId: int32
}

struct ChannelEscrowStorage {
    parties: Cell<ChannelEscrowParties>
    terms: Cell<ChannelEscrowTerms>
    validatorKeys: map<uint8, uint256>
    // 0 awaiting payment, 1 funded, 2 settlement dispatched,
    // 3 refund dispatched, 4 dispatch bounced (quarantined).
    state: uint8
    fundedAt: uint64
    decisionHash: uint256
}

struct ChannelEscrowDecision {
    domain: uint32
    networkGlobalId: int32
    vault: address
    orderId: uint128
    evidenceHash: uint256
    outcome: uint8
    costs: coins
    expiresAt: uint64
}

struct ChannelEscrowSignatures {
    signatures: map<uint8, cell>
}

struct (0x43480101) FundChannelEscrow {
    orderId: uint128
}

struct (0x43480102) ResolveChannelEscrow {
    statement: cell
    signatures: Cell<ChannelEscrowSignatures>
}

struct (0x43480103) ChannelEscrowPayout {
    orderId: uint128
    decisionHash: uint256
    kind: uint8
}

type ChannelEscrowMessage = FundChannelEscrow | ResolveChannelEscrow

contract ChannelEscrow {
    author: "TON Market"
    version: "0.1.0"
    description: "Independent off-chain channel escrow candidate, not released"
    storage: ChannelEscrowStorage
    incomingMessages: ChannelEscrowMessage
}

fun ChannelEscrowStorage.load(): ChannelEscrowStorage {
    return ChannelEscrowStorage.fromCell(contract.getData());
}

fun ChannelEscrowStorage.save(self) {
    contract.setData(self.toCell());
}

fun checkChannelValidators(keys: map<uint8, uint256>) {
    val a = keys.get(0);
    val b = keys.get(1);
    val c = keys.get(2);
    assert (a.isFound && b.isFound && c.isFound) throw 815;
    val ka = a.loadValue();
    val kb = b.loadValue();
    val kc = c.loadValue();
    assert (ka != 0 && kb != 0 && kc != 0 && ka != kb && ka != kc && kb != kc) throw 815;
}

fun sendChannelPayout(dest: address, amount: coins, orderId: uint128, decisionHash: uint256, kind: uint8) {
    if (amount > 0) {
        createMessage({
            bounce: BounceMode.RichBounce,
            value: amount,
            dest,
            body: ChannelEscrowPayout { orderId, decisionHash, kind },
        }).send(SEND_MODE_PAY_FEES_SEPARATELY);
    }
}

fun onInternalMessage(in: InMessage) {
    if (in.body.isEmpty()) {
        return;
    }
    val msg = lazy ChannelEscrowMessage.fromSlice(in.body);
    var s = ChannelEscrowStorage.load();
    val p = s.parties.load();
    val t = s.terms.load();
    // Candidate StateInit is domain-labelled testnet. This label alone is not
    // a runtime network check; deployment tooling must enforce the actual network.
    assert (t.networkGlobalId == -3) throw 810;
    assert (t.orderId > 0 && t.recipientCommitment != 0 && t.price > 0 && t.reserve == grams("0.2") && t.feeBps <= 500) throw 810;
    assert (p.buyer != p.seller && p.buyer != contract.getAddress() && p.seller != contract.getAddress() && p.treasury != contract.getAddress()) throw 810;
    match (msg) {
        FundChannelEscrow => {
            assert (in.senderAddress == p.buyer) throw 811;
            assert (s.state == 0 && msg.orderId == t.orderId) throw 812;
            assert (blockchain.now() <= t.payUntil) throw 813;
            checkChannelValidators(s.validatorKeys);
            assert (in.valueCoins == t.price + t.reserve) throw 814;
            // Storage and action fees are funded separately by the operator.
            assert (contract.getOriginalBalance() >= t.price + t.reserve + grams("0.05")) throw 814;
            s.state = 1;
            s.fundedAt = blockchain.now();
            s.save();
        }
        ResolveChannelEscrow => {
            assert (s.state == 1) throw 812;
            val d = ChannelEscrowDecision.fromCell(msg.statement);
            val hash = msg.statement.hash();
            assert (d.domain == CHANNEL_DECISION_DOMAIN && d.networkGlobalId == t.networkGlobalId && d.vault == contract.getAddress() && d.orderId == t.orderId && d.evidenceHash != 0) throw 816;
            assert (d.expiresAt >= blockchain.now() && d.expiresAt <= blockchain.now() + 900) throw 813;
            assert (d.outcome == 1 || d.outcome == 2) throw 816;
            assert (d.costs <= t.reserve) throw 814;
            // Refunds require at least the 24h cancellation window plus 1h
            // review. Signers must additionally verify the actual cancellation request.
            if (d.outcome == 2) {
                assert (blockchain.now() >= s.fundedAt + 90000) throw 813;
            }
            checkChannelValidators(s.validatorKeys);
            val bundle = msg.signatures.load();
            var i: uint8 = 0;
            while (i < 3) {
                val key = s.validatorKeys.get(i);
                val sig = bundle.signatures.get(i);
                assert (key.isFound && sig.isFound) throw 815;
                val bytes = sig.loadValue().beginParse();
                assert (bytes.remainingBitsCount() == 512 && bytes.remainingRefsCount() == 0) throw 815;
                assert (isSignatureValid(hash, bytes, key.loadValue())) throw 815;
                i += 1;
            }
            assert (contract.getOriginalBalance() >= t.price + t.reserve + grams("0.05")) throw 814;
            s.decisionHash = hash;
            if (d.outcome == 1) {
                val fee = (t.price * t.feeBps / 10000) as coins;
                s.state = 2;
                s.save();
                sendChannelPayout(p.seller, t.price - fee, t.orderId, hash, 1);
                sendChannelPayout(p.treasury, fee + d.costs, t.orderId, hash, 2);
                sendChannelPayout(p.buyer, t.reserve - d.costs, t.orderId, hash, 3);
            } else {
                s.state = 3;
                s.save();
                sendChannelPayout(p.buyer, t.price + t.reserve - d.costs, t.orderId, hash, 4);
                sendChannelPayout(p.treasury, d.costs, t.orderId, hash, 2);
            }
        }
    }
}

fun onBouncedMessage(in: InMessageBounced) {
    var s = ChannelEscrowStorage.load();
    if (s.state != 2 && s.state != 3) { return; }
    val p = s.parties.load();
    if (in.senderAddress != p.buyer && in.senderAddress != p.seller && in.senderAddress != p.treasury) { return; }
    if (in.bouncedBody.remainingBitsCount() < 32 || in.bouncedBody.preloadUint(32) != 0xfffffffe) { return; }
    try {
        val rich = lazy RichBounceBody.fromSlice(in.bouncedBody);
        val sent = ChannelEscrowPayout.fromCell(rich.originalBody);
        if (sent.orderId == s.terms.load().orderId && sent.decisionHash == s.decisionHash) {
            // Never retry from a bounce alone. A separate finalized receipt
            // reconciliation is required before any recovery path is released.
            s.state = 4;
            s.save();
        }
    } catch {}
}

get fun channelEscrowStatus(): uint8 { return ChannelEscrowStorage.load().state; }
get fun channelEscrowFundedAt(): uint64 { return ChannelEscrowStorage.load().fundedAt; }
get fun channelEscrowDecisionHash(): uint256 { return ChannelEscrowStorage.load().decisionHash; }
get fun channelEscrowTerms(): ChannelEscrowTerms { return ChannelEscrowStorage.load().terms.load(); }
get fun channelEscrowParties(): ChannelEscrowParties { return ChannelEscrowStorage.load().parties.load(); }
