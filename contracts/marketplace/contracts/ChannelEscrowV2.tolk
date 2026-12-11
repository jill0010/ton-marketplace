import "@stdlib/tvm-lowlevel"

// Independent per-order candidate. No deployment or production release in this change.
// TON authenticates the three signatures, not Telegram's off-chain ownership itself.
const CHANNEL_V2_DECISION_DOMAIN = 0x43484432

struct ChannelEscrowV2Parties {
    buyer: address
    seller: address
    treasury: address
}

struct ChannelEscrowV2Terms {
    orderId: uint128
    recipientCommitment: uint256
    price: coins
    reserve: coins
    feeBps: uint16
    payUntil: uint64
    networkGlobalId: int32
}

struct ChannelEscrowV2Storage {
    parties: Cell<ChannelEscrowV2Parties>
    terms: Cell<ChannelEscrowV2Terms>
    validatorKeys: map<uint8, uint256>
    // 0 awaiting payment, 1 funded, 2 settlement dispatched,
    // 3 refund dispatched, 4 dispatch bounced (quarantined), 5 split dispatched.
    state: uint8
    fundedAt: uint64
    decisionHash: uint256
}

struct ChannelEscrowV2Allocation {
    buyerPrincipal: coins
    agreementHash: uint256
}

struct ChannelEscrowV2Decision {
    domain: uint32
    networkGlobalId: int32
    vault: address
    orderId: uint128
    evidenceHash: uint256
    outcome: uint8
    costs: coins
    expiresAt: uint64
    allocation: Cell<ChannelEscrowV2Allocation>
}

struct ChannelEscrowV2Signatures {
    signatures: map<uint8, cell>
}

struct (0x43480101) FundChannelEscrowV2 {
    orderId: uint128
}

struct (0x43480202) ResolveChannelEscrowV2 {
    statement: cell
    signatures: Cell<ChannelEscrowV2Signatures>
}

struct (0x43480203) ChannelEscrowV2Payout {
    orderId: uint128
    decisionHash: uint256
    kind: uint8
}

type ChannelEscrowV2Message = FundChannelEscrowV2 | ResolveChannelEscrowV2

contract ChannelEscrowV2 {
    author: "TON Market"
    version: "0.2.0"
    description: "Testnet-only channel escrow V2 with agreed principal split, not released"
    storage: ChannelEscrowV2Storage
    incomingMessages: ChannelEscrowV2Message
}

fun ChannelEscrowV2Storage.load(): ChannelEscrowV2Storage {
    return ChannelEscrowV2Storage.fromCell(contract.getData());
}

fun ChannelEscrowV2Storage.save(self) {
    contract.setData(self.toCell());
}

fun checkChannelV2Validators(keys: map<uint8, uint256>) {
    val a = keys.get(0);
    val b = keys.get(1);
    val c = keys.get(2);
    assert (a.isFound && b.isFound && c.isFound) throw 815;
    val ka = a.loadValue();
    val kb = b.loadValue();
    val kc = c.loadValue();
    assert (ka != 0 && kb != 0 && kc != 0 && ka != kb && ka != kc && kb != kc) throw 815;
}

fun sendChannelV2Payout(dest: address, amount: coins, orderId: uint128, decisionHash: uint256, kind: uint8) {
    if (amount > 0) {
        createMessage({
            bounce: BounceMode.RichBounce,
            value: amount,
            dest,
            body: ChannelEscrowV2Payout { orderId, decisionHash, kind },
        }).send(SEND_MODE_PAY_FEES_SEPARATELY);
    }
}

fun onInternalMessage(in: InMessage) {
    if (in.body.isEmpty()) {
        return;
    }
    val msg = lazy ChannelEscrowV2Message.fromSlice(in.body);
    var s = ChannelEscrowV2Storage.load();
    val p = s.parties.load();
    val t = s.terms.load();
    // Candidate StateInit is domain-labelled testnet. This label alone is not
    // a runtime network check; deployment tooling must enforce the actual network.
    assert (t.networkGlobalId == -3) throw 810;
    assert (t.orderId > 0 && t.recipientCommitment != 0 && t.price > 0 && t.reserve == grams("0.2") && t.feeBps <= 500) throw 810;
    assert (p.buyer != p.seller && p.buyer != contract.getAddress() && p.seller != contract.getAddress() && p.treasury != contract.getAddress()) throw 810;
    match (msg) {
        FundChannelEscrowV2 => {
            assert (in.senderAddress == p.buyer) throw 811;
            assert (s.state == 0 && msg.orderId == t.orderId) throw 812;
            assert (blockchain.now() <= t.payUntil) throw 813;
            checkChannelV2Validators(s.validatorKeys);
            assert (in.valueCoins == t.price + t.reserve) throw 814;
            // Storage and action fees are funded separately by the operator.
            assert (contract.getOriginalBalance() >= t.price + t.reserve + grams("0.05")) throw 814;
            s.state = 1;
            s.fundedAt = blockchain.now();
            s.save();
        }
        ResolveChannelEscrowV2 => {
            assert (s.state == 1) throw 812;
            val d = ChannelEscrowV2Decision.fromCell(msg.statement);
            val hash = msg.statement.hash();
            assert (d.domain == CHANNEL_V2_DECISION_DOMAIN && d.networkGlobalId == t.networkGlobalId && d.vault == contract.getAddress() && d.orderId == t.orderId && d.evidenceHash != 0) throw 816;
            assert (d.expiresAt >= blockchain.now() && d.expiresAt <= blockchain.now() + 900) throw 813;
            assert (d.outcome == 1 || d.outcome == 2 || d.outcome == 3) throw 816;
            val allocation = d.allocation.load();
            if (d.outcome == 3) {
                // Only zero-fee orders; retain all reserve for the original buyer.
                // An agreement hash is signed by all three validators, not proof
                // of Telegram consent by itself. Validators must verify consent.
                assert (t.feeBps == 0 && d.costs == 0 && allocation.agreementHash != 0 && allocation.buyerPrincipal <= t.price) throw 814;
            } else {
                assert (allocation.buyerPrincipal == 0 && allocation.agreementHash == 0) throw 816;
            }
            assert (d.costs <= t.reserve) throw 814;
            // Refunds require at least the 24h cancellation window plus 1h
            // review. Signers must additionally verify the actual cancellation request.
            if (d.outcome == 2 || d.outcome == 3) {
                assert (blockchain.now() >= s.fundedAt + 90000) throw 813;
            }
            checkChannelV2Validators(s.validatorKeys);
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
                sendChannelV2Payout(p.seller, t.price - fee, t.orderId, hash, 1);
                sendChannelV2Payout(p.treasury, fee + d.costs, t.orderId, hash, 2);
                sendChannelV2Payout(p.buyer, t.reserve - d.costs, t.orderId, hash, 3);
            } else if (d.outcome == 3) {
                s.state = 5;
                s.save();
                sendChannelV2Payout(p.buyer, allocation.buyerPrincipal + t.reserve, t.orderId, hash, 5);
                sendChannelV2Payout(p.seller, t.price - allocation.buyerPrincipal, t.orderId, hash, 6);
            } else {
                s.state = 3;
                s.save();
                sendChannelV2Payout(p.buyer, t.price + t.reserve - d.costs, t.orderId, hash, 4);
                sendChannelV2Payout(p.treasury, d.costs, t.orderId, hash, 2);
            }
        }
    }
}

fun onBouncedMessage(in: InMessageBounced) {
    var s = ChannelEscrowV2Storage.load();
    if (s.state != 2 && s.state != 3 && s.state != 5) { return; }
    val p = s.parties.load();
    if (in.senderAddress != p.buyer && in.senderAddress != p.seller && in.senderAddress != p.treasury) { return; }
    if (in.bouncedBody.remainingBitsCount() < 32 || in.bouncedBody.preloadUint(32) != 0xfffffffe) { return; }
    try {
        val rich = lazy RichBounceBody.fromSlice(in.bouncedBody);
        val sent = ChannelEscrowV2Payout.fromCell(rich.originalBody);
        if (sent.orderId == s.terms.load().orderId && sent.decisionHash == s.decisionHash) {
            // Never retry from a bounce alone. A separate finalized receipt
            // reconciliation is required before any recovery path is released.
            s.state = 4;
            s.save();
        }
    } catch {}
}

get fun channelEscrowV2Status(): uint8 { return ChannelEscrowV2Storage.load().state; }
get fun channelEscrowV2FundedAt(): uint64 { return ChannelEscrowV2Storage.load().fundedAt; }
get fun channelEscrowV2DecisionHash(): uint256 { return ChannelEscrowV2Storage.load().decisionHash; }
get fun channelEscrowV2Terms(): ChannelEscrowV2Terms { return ChannelEscrowV2Storage.load().terms.load(); }
get fun channelEscrowV2Parties(): ChannelEscrowV2Parties { return ChannelEscrowV2Storage.load().parties.load(); }
