// S08 F03: one already-quorum-verified reserve attestation on TON TESTNET.
// Acton uses its existing configured "deployer" wallet; no wallet secret is
// exposed to GitHub or passed through the settlement BOC. Never use mainnet.
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/ReserveVaultV3"
import "@contracts/SettlementAttestationVerifierV3"

fun main() {
    assert (env<bool>("V3_F03_TESTNET_SETTLEMENT_BROADCAST_APPROVED") ?? false) throw 821;
    assert ((env<int>("V3_F03_NETWORK_GLOBAL_ID") ?? 0) == -3) throw 821;
    val senderAddress = env<address>("V3_F03_AUTHORIZED_SENDER");
    val marketplace = env<address>("V3_F03_MARKETPLACE_ADDRESS");
    val vault = env<address>("V3_F03_VAULT_ADDRESS");
    val orderId = env<int>("V3_F03_ORDER_ID");
    val expectedHash = env<int>("V3_F03_STATEMENT_HASH");
    val body = env<cell>("V3_F03_SETTLEMENT_BODY_BOC");
    assert (senderAddress != null && marketplace != null && vault != null &&
            orderId != null && orderId! > 0 && expectedHash != null && body != null) throw 821;
    val sender = scripts.wallet("deployer");
    assert (sender.address == senderAddress!) throw 821;
    val submission = SubmitReserveAttestationV3.fromCell(body!);
    assert (submission.statement.hash() == expectedHash!) throw 869;
    val statement = SettlementStatementRootV3.fromCell(submission.statement);
    assert (statement.domain == 0x56523301 &&
            statement.schemaVersion == 2 && statement.networkGlobalId == -3) throw 869;
    val identity = statement.identity.load();
    assert (identity.marketplace == marketplace! &&
            identity.vault == vault! && identity.orderId == orderId!) throw 869;
    val result = statement.result.load();
    assert (result.outcome == 1 && result.settledAmount == identity.principal) throw 869;
    assert (net.runGetMethod<uint8>(vault!, "reserveVaultStatusV3") == 2) throw 870;
    assert (net.runGetMethod<coins>(vault!, "reserveVaultInFlightV3") == result.settledAmount) throw 870;
    val response = net.send(sender.address, createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.12"),
        dest: vault!,
        body: body!,
    }));
    response.waitForTrace();
    assert (net.runGetMethod<uint8>(vault!, "reserveVaultStatusV3") == 3) throw 871;
    assert (net.runGetMethod<coins>(vault!, "reserveVaultInFlightV3") == 0) throw 871;
    assert (net.runGetMethod<coins>(vault!, "reserveVaultPaidV3") == result.settledAmount) throw 871;
    println("F03_TESTNET_SETTLEMENT_FINALIZED: {}", expectedHash!);
}
