import "@stdlib/tvm-lowlevel"

// P2.3 emulator-only admission/custody candidate. No dispatch or release path.
// Same immutable StateInit per asset and authority configuration, across epochs.
// Canonical registry and deployment authorization are mandatory before any release.
const CHANNEL_ADMISSION_DOMAIN = 0x43414131
const CHANNEL_QUOTE_DOMAIN = 0x43415131

struct ChannelAdmissionCommercial {
    seller: address
    price: coins
    reserve: coins
    feeBps: uint16
}

struct ChannelAdmissionTerms {
    domain: uint32
    networkGlobalId: int32
    admission: address
    assetCommitment: uint256
    epoch: uint64
    listed: bool
    commercial: Cell<ChannelAdmissionCommercial>
}

struct ChannelAdmissionQuoteParties {
    buyer: address
    recipientCommitment: uint256
    amount: coins
}

struct ChannelAdmissionQuote {
    domain: uint32
    networkGlobalId: int32
    admission: address
    termsHash: uint256
    orderId: uint128
    payUntil: uint64
    parties: Cell<ChannelAdmissionQuoteParties>
}

struct ChannelAdmissionSignatures {
    signatures: map<uint8, cell>
}

struct ChannelAdmissionReceipt {
    payer: address
    orderId: uint128
    quoteHash: uint256
    amount: coins
    // 0 accepted; 1 already funded; 2 stale/unlisted; 3 expired;
    // 4 incompatible signed commercial terms.
    reason: uint8
}

struct ChannelAdmissionV1Storage {
    assetCommitment: uint256
    networkGlobalId: int32
    validatorKeys: map<uint8, uint256>
    epoch: uint64
    listed: bool
    terms: cell
    winner: cell
    fundedAt: uint64
    acceptedPrincipal: coins
    rejectedPrincipal: coins
    rejectedCount: uint64
    rejected: map<uint64, Cell<ChannelAdmissionReceipt>>
}

struct (0x43410101) PublishChannelAdmissionV1 {
    statement: cell
    signatures: Cell<ChannelAdmissionSignatures>
}

struct (0x43410102) FundChannelAdmissionV1 {
    quote: cell
    signatures: Cell<ChannelAdmissionSignatures>
}

type ChannelAdmissionV1Message = PublishChannelAdmissionV1 | FundChannelAdmissionV1

contract ChannelAdmissionV1 {
    author: "TON Market"
    version: "0.1.0"
    description: "Emulator-only canonical asset admission; no payout or deployment release"
    storage: ChannelAdmissionV1Storage
    incomingMessages: ChannelAdmissionV1Message
}

fun ChannelAdmissionV1Storage.load(): ChannelAdmissionV1Storage {
    return ChannelAdmissionV1Storage.fromCell(contract.getData());
}

fun ChannelAdmissionV1Storage.save(self) {
    contract.setData(self.toCell());
}

fun checkAdmissionSignatures(keys: map<uint8, uint256>, statement: cell, bundle: Cell<ChannelAdmissionSignatures>) {
    val a = keys.get(0);
    val b = keys.get(1);
    val c = keys.get(2);
    assert (a.isFound && b.isFound && c.isFound) throw 851;
    val ka = a.loadValue();
    val kb = b.loadValue();
    val kc = c.loadValue();
    assert (ka != 0 && kb != 0 && kc != 0 && ka != kb && ka != kc && kb != kc) throw 851;
    val signatures = bundle.load();
    val hash = statement.hash();
    var i: uint8 = 0;
    while (i < 3) {
        val key = keys.get(i);
        val sig = signatures.signatures.get(i);
        assert (key.isFound && sig.isFound) throw 851;
        val bytes = sig.loadValue().beginParse();
        assert (bytes.remainingBitsCount() == 512 && bytes.remainingRefsCount() == 0) throw 851;
        assert (isSignatureValid(hash, bytes, key.loadValue())) throw 851;
        i += 1;
    }
}

fun onInternalMessage(in: InMessage) {
    // Operational top-ups only. Empty/malformed transfers are not purchases.
    if (in.body.isEmpty()) { return; }
    val msg = lazy ChannelAdmissionV1Message.fromSlice(in.body);
    var s = ChannelAdmissionV1Storage.load();
    // Domain label only; no real-network deployment or send script is provided.
    assert (s.networkGlobalId == -3 && s.assetCommitment != 0) throw 850;
    match (msg) {
        PublishChannelAdmissionV1 => {
            val t = ChannelAdmissionTerms.fromCell(msg.statement);
            val c = t.commercial.load();
            assert (t.domain == CHANNEL_ADMISSION_DOMAIN && t.networkGlobalId == s.networkGlobalId && t.admission == contract.getAddress() && t.assetCommitment == s.assetCommitment) throw 852;
            assert (t.epoch > s.epoch && s.acceptedPrincipal == 0) throw 853;
            assert (c.seller != contract.getAddress() && c.price > 0 && c.reserve == grams("0.2") && c.feeBps <= 500) throw 854;
            checkAdmissionSignatures(s.validatorKeys, msg.statement, msg.signatures);
            s.epoch = t.epoch;
            s.listed = t.listed;
            s.terms = msg.statement;
            s.save();
        }
        FundChannelAdmissionV1 => {
            val q = ChannelAdmissionQuote.fromCell(msg.quote);
            val p = q.parties.load();
            assert (q.domain == CHANNEL_QUOTE_DOMAIN && q.networkGlobalId == s.networkGlobalId && q.admission == contract.getAddress() && q.orderId != 0 && p.recipientCommitment != 0) throw 852;
            assert (in.senderAddress == p.buyer && p.buyer != contract.getAddress()) throw 855;
            assert (p.amount > grams("0.2") && in.valueCoins == p.amount) throw 854;
            checkAdmissionSignatures(s.validatorKeys, msg.quote, msg.signatures);
            // Never use a previous buyer's principal for fees. Candidate headroom
            // is provisional; P2.4 must prove operational/storage bounds.
            assert (contract.getOriginalBalance() >= s.acceptedPrincipal + s.rejectedPrincipal + p.amount + grams("0.05")) throw 856;
            var reason: uint8 = 0;
            if (s.acceptedPrincipal > 0) {
                reason = 1;
            } else if (s.epoch == 0 || !s.listed || q.termsHash != s.terms.hash()) {
                reason = 2;
            } else if (blockchain.now() > q.payUntil) {
                reason = 3;
            } else {
                val t = ChannelAdmissionTerms.fromCell(s.terms);
                val c = t.commercial.load();
                if (p.buyer == c.seller || p.amount != c.price + c.reserve) {
                    reason = 4;
                }
            }
            val receipt = ChannelAdmissionReceipt {
                payer: in.senderAddress,
                orderId: q.orderId,
                quoteHash: msg.quote.hash(),
                amount: p.amount,
                reason,
            };
            if (reason == 0) {
                // The authoritative state transition and custody happen in one
                // transaction at this asset address, without async vault handoff.
                s.winner = receipt.toCell();
                s.acceptedPrincipal = p.amount;
                s.fundedAt = blockchain.now();
                s.listed = false;
            } else {
                // Each actual incoming payment gets its own receipt, including
                // duplicate quote sends. Not refunded yet; no payout is possible.
                s.rejectedCount += 1;
                s.rejected.set(s.rejectedCount, receipt.toCell());
                s.rejectedPrincipal += p.amount;
            }
            s.save();
        }
    }
}

get fun channelAdmissionEpoch(): uint64 { return ChannelAdmissionV1Storage.load().epoch; }
get fun channelAdmissionListed(): bool { return ChannelAdmissionV1Storage.load().listed; }
get fun channelAdmissionFundedAt(): uint64 { return ChannelAdmissionV1Storage.load().fundedAt; }
get fun channelAdmissionAccepted(): coins { return ChannelAdmissionV1Storage.load().acceptedPrincipal; }
get fun channelAdmissionRejected(): coins { return ChannelAdmissionV1Storage.load().rejectedPrincipal; }
get fun channelAdmissionRejectedCount(): uint64 { return ChannelAdmissionV1Storage.load().rejectedCount; }
get fun channelAdmissionWinner(): ChannelAdmissionReceipt? {
    val s = ChannelAdmissionV1Storage.load();
    if (s.acceptedPrincipal == 0) { return null; }
    return ChannelAdmissionReceipt.fromCell(s.winner);
}
get fun channelAdmissionRejectedReceipt(index: uint64): ChannelAdmissionReceipt? {
    val result = ChannelAdmissionV1Storage.load().rejected.get(index);
    if (!result.isFound) { return null; }
    return ChannelAdmissionReceipt.fromCell(result.loadValue());
}
