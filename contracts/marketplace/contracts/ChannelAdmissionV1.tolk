import "@stdlib/tvm-lowlevel"

// P2.4 emulator-only candidate. Rejected payment refund only; no winner release.
// Same immutable StateInit per asset and authority configuration, across epochs.
// Canonical registry and deployment authorization are mandatory before any release.
const CHANNEL_ADMISSION_DOMAIN = 0x43414131
const CHANNEL_QUOTE_DOMAIN = 0x43415131
const CHANNEL_REFUND_DOMAIN = 0x43415231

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

// Absent progress = held, 1 = in flight / unknown, 2 = attested paid,
// 3 = returned with possible deficit. One normal retry; one separately reviewed recovery after a second actual return.
struct ChannelAdmissionRefundProgress {
    status: uint8
    attempt: uint8
    returned: coins
    dispatchHash: uint256
}
struct ChannelAdmissionRefundLedger {
    receipts: map<uint64, Cell<ChannelAdmissionReceipt>>
    progress: map<uint64, Cell<ChannelAdmissionRefundProgress>>
    consumedEvidence: map<uint256, bool>
    held: coins
    inFlight: coins
    paid: coins
    deficit: coins
}
struct ChannelAdmissionRefundEvidence {
    dispatchHash: uint256
    evidenceHash: uint256
}
struct ChannelAdmissionRefundStatement {
    domain: uint32
    networkGlobalId: int32
    admission: address
    receiptIndex: uint64
    receiptHash: uint256
    attempt: uint8
    // 1 normal dispatch/retry; 2 independently attested credit;
    // 3 exceptional recovery after two actual returns, with new review evidence.
    action: uint8
    expiresAt: uint64
    evidence: Cell<ChannelAdmissionRefundEvidence>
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
    refunds: Cell<ChannelAdmissionRefundLedger>
}

struct (0x43410101) PublishChannelAdmissionV1 {
    statement: cell
    signatures: Cell<ChannelAdmissionSignatures>
}

struct (0x43410102) FundChannelAdmissionV1 {
    quote: cell
    signatures: Cell<ChannelAdmissionSignatures>
}

struct (0x43410103) ResolveChannelRejectedPaymentV1 {
    statement: cell
    signatures: Cell<ChannelAdmissionSignatures>
}
struct (0x43410104) ChannelRejectedRefundV1 {
    receiptIndex: uint64
    receiptHash: uint256
    attempt: uint8
    amount: coins
}

type ChannelAdmissionV1Message = PublishChannelAdmissionV1 | FundChannelAdmissionV1 | ResolveChannelRejectedPaymentV1

contract ChannelAdmissionV1 {
    author: "TON Market"
    version: "0.3.0"
    description: "Emulator-only asset admission and rejected payment refund; no winner payout or deployment release"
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
    var ledger = s.refunds.load();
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
            assert (contract.getOriginalBalance() >= s.acceptedPrincipal + ledger.held + p.amount + grams("0.05")) throw 856;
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
                // duplicate quote sends. Each rejected payment is a separate liability.
                s.rejectedCount += 1;
                ledger.receipts.set(s.rejectedCount, receipt.toCell());
                ledger.held += p.amount;
                s.rejectedPrincipal += p.amount;
                s.refunds = ledger.toCell();
            }
            s.save();
        }
        ResolveChannelRejectedPaymentV1 => {
            val d = ChannelAdmissionRefundStatement.fromCell(msg.statement);
            val e = d.evidence.load();
            assert (d.domain == CHANNEL_REFUND_DOMAIN && d.networkGlobalId == s.networkGlobalId && d.admission == contract.getAddress()) throw 857;
            assert (d.expiresAt >= blockchain.now() && d.expiresAt <= blockchain.now() + 900) throw 857;
            val found = ledger.receipts.get(d.receiptIndex);
            assert (found.isFound) throw 858;
            val receiptCell = found.loadValue();
            val r = receiptCell.load();
            assert (r.reason != 0 && d.receiptHash == receiptCell.hash()) throw 858;
            checkAdmissionSignatures(s.validatorKeys, msg.statement, msg.signatures);
            val current = ledger.progress.get(d.receiptIndex);
            var p = ChannelAdmissionRefundProgress {status:0,attempt:0,returned:0,dispatchHash:0};
            if (current.isFound) { p = current.loadValue().load(); }
            if (d.action == 1 || d.action == 3) {
                if (d.action == 1) {
                    assert (e.dispatchHash == 0 && e.evidenceHash == 0) throw 857;
                    assert ((p.status == 0 && p.attempt == 0) || (p.status == 3 && p.attempt == 1)) throw 859;
                } else {
                    // Explicit 3/3 exceptional recovery only after the second
                    // actual return. Never a timeout-based third send.
                    assert (p.status == 3 && p.attempt == 2) throw 859;
                    assert (e.dispatchHash == p.dispatchHash && e.dispatchHash != 0 && e.evidenceHash != 0) throw 857;
                    assert (!ledger.consumedEvidence.get(e.evidenceHash).isFound) throw 860;
                }
                assert (d.attempt == p.attempt + 1) throw 859;
                var shortfall: coins = 0;
                if (p.status == 3) { shortfall = r.amount - p.returned; }
                // Require newly attached operational funding and exact principal
                // deficit on retry. Never borrow from another receipt or winner.
                assert (in.valueCoins == shortfall + grams("0.1")) throw 856;
                assert (ledger.deficit >= shortfall) throw 856;
                assert (contract.getOriginalBalance() >= s.acceptedPrincipal + ledger.held + shortfall + grams("0.05")) throw 856;
                ledger.deficit -= shortfall;
                ledger.held += shortfall;
                assert (ledger.held >= r.amount) throw 856;
                ledger.held -= r.amount;
                ledger.inFlight += r.amount;
                val body = ChannelRejectedRefundV1 {receiptIndex:d.receiptIndex,receiptHash:d.receiptHash,attempt:d.attempt,amount:r.amount}.toCell();
                p.status = 1;
                p.attempt = d.attempt;
                p.returned = 0;
                p.dispatchHash = body.hash();
                if (d.action == 3) { ledger.consumedEvidence.set(e.evidenceHash,true); }
                ledger.progress.set(d.receiptIndex,p.toCell());
                s.refunds = ledger.toCell();
                s.save();
                // No ignore-errors flag: action failure must not commit dispatch state.
                createMessage({bounce:BounceMode.RichBounce,value:r.amount,dest:r.payer,body}).send(SEND_MODE_PAY_FEES_SEPARATELY);
            } else {
                assert (d.action == 2 && p.status == 1 && d.attempt == p.attempt) throw 859;
                assert (e.dispatchHash == p.dispatchHash && e.dispatchHash != 0 && e.evidenceHash != 0) throw 857;
                assert (!ledger.consumedEvidence.get(e.evidenceHash).isFound) throw 860;
                assert (in.valueCoins == grams("0.1") && ledger.inFlight >= r.amount) throw 856;
                ledger.consumedEvidence.set(e.evidenceHash,true);
                // Signers attest independently finalized recipient credit for this
                // exact receipt/attempt. Silence or timeout never authorizes retry.
                ledger.inFlight -= r.amount;
                ledger.paid += r.amount;
                p.status = 2;
                ledger.progress.set(d.receiptIndex,p.toCell());
                s.refunds = ledger.toCell();
                s.save();
            }
        }
    }
}

fun onBouncedMessage(in: InMessageBounced) {
    if (in.bouncedBody.remainingBitsCount() < 32 || in.bouncedBody.preloadUint(32) != 0xfffffffe) { return; }
    try {
        val rich = lazy RichBounceBody.fromSlice(in.bouncedBody);
        val info = RichBounceOriginalMsgInfo.fromCell(rich.originalInfo);
        val sent = ChannelRejectedRefundV1.fromCell(rich.originalBody);
        var s = ChannelAdmissionV1Storage.load();
        var ledger = s.refunds.load();
        val found = ledger.receipts.get(sent.receiptIndex);
        val current = ledger.progress.get(sent.receiptIndex);
        if (!found.isFound || !current.isFound) { return; }
        val rc = found.loadValue();
        val r = rc.load();
        var p = current.loadValue().load();
        if (in.senderAddress != r.payer || p.status != 1 || sent.attempt != p.attempt || sent.receiptHash != rc.hash() || sent.amount != r.amount || rich.originalBody.hash() != p.dispatchHash || info.valueCoins != r.amount || in.valueCoins <= 0 || in.valueCoins > r.amount || ledger.inFlight < r.amount) { return; }
        ledger.inFlight -= r.amount;
        ledger.held += in.valueCoins;
        ledger.deficit += r.amount - in.valueCoins;
        p.status = 3;
        p.returned = in.valueCoins;
        ledger.progress.set(sent.receiptIndex,p.toCell());
        s.refunds = ledger.toCell();
        s.save();
    } catch {}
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
    val result = ChannelAdmissionV1Storage.load().refunds.load().receipts.get(index);
    if (!result.isFound) { return null; }
    return ChannelAdmissionReceipt.fromCell(result.loadValue());
}

get fun channelAdmissionRefundAccounting(): (coins,coins,coins,coins) {
    val l = ChannelAdmissionV1Storage.load().refunds.load();
    return (l.held,l.inFlight,l.paid,l.deficit);
}
get fun channelAdmissionRefundProgress(index: uint64): ChannelAdmissionRefundProgress? {
    val result = ChannelAdmissionV1Storage.load().refunds.load().progress.get(index);
    if (!result.isFound) { return null; }
    return result.loadValue().load();
}
get fun channelAdmissionReceiptHash(index: uint64): uint256 {
    val r = ChannelAdmissionV1Storage.load().refunds.load().receipts.get(index);
    if (!r.isFound) { return 0; }
    return r.loadValue().hash();
}
