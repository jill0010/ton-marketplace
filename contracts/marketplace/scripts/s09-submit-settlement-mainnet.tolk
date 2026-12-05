// S09: production TON MAINNET Vault settlement candidate.
// Not invoked by the current assembly-only service. Requires two separate
// operator approval flags and an explicitly pinned wallet at runtime.
// The on-chain Vault state after an accepted trace is NOT Masterchain finality.
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/ReserveVaultV3"
import "@contracts/SettlementAttestationVerifierV3"

fun main() {
    assert (env<bool>("V3_S09_MAINNET_SETTLEMENT_BROADCAST_APPROVED") ?? false) throw 821;
    assert (env<bool>("V3_S09_MAINNET_RELEASE_APPROVED") ?? false) throw 821;
    assert ((env<int>("V3_S09_NETWORK_GLOBAL_ID") ?? 0) == -239) throw 821;
    val senderAddress = env<address>("V3_S09_AUTHORIZED_SENDER");
    val marketplace = env<address>("V3_S09_MARKETPLACE_ADDRESS");
    val vault = env<address>("V3_S09_VAULT_ADDRESS");
    val orderId = env<int>("V3_S09_ORDER_ID");
    val expectedHash = env<int>("V3_S09_STATEMENT_HASH");
    val body = env<cell>("V3_S09_SETTLEMENT_BODY_BOC");
    assert (senderAddress != null && marketplace != null && vault != null &&
            orderId != null && orderId! > 0 && expectedHash != null && body != null) throw 821;
    val sender = scripts.wallet("deployer");
    assert (sender.address == senderAddress!) throw 821;
    val submission = SubmitReserveAttestationV3.fromCell(body!);
    assert (submission.statement.hash() == expectedHash!) throw 869;
    val statement = SettlementStatementRootV3.fromCell(submission.statement);
    assert (statement.domain == 0x56523301 &&
            statement.schemaVersion == 2 && statement.networkGlobalId == -239) throw 869;
    val identity = statement.identity.load();
    assert (identity.marketplace == marketplace! &&
            identity.vault == vault! && identity.orderId == orderId!) throw 869;
    val result = statement.result.load();
    assert (result.outcome == 1 && result.settledAmount == identity.principal) throw 869;
    // Resolve the canonical Vault from the Marketplace for this exact order.
    // Never rely solely on the address supplied by the signed statement.
    val boundVault = net.runGetMethod<address?>(marketplace!, "marketplaceReserveVaultV3", [orderId!]);
    assert (boundVault != null && boundVault! == vault!) throw 870;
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
    println("S09_MAINNET_VAULT_SETTLEMENT_OBSERVED: {}", expectedHash!);
}
