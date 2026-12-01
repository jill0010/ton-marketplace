// S08 F04: compile only five production code cells; no wallet/network/deployment.
import "@acton/build"
import "@acton/io"

fun main() {
    println("F04_MARKETPLACE_CODE_HASH: {}", build("MarketplaceReserveV3").hash());
    println("F04_ESCROW_CODE_HASH: {}", build("NFTEscrowV2").hash());
    println("F04_COORDINATOR_CODE_HASH: {}", build("ReserveCoordinatorV3").hash());
    println("F04_VAULT_CODE_HASH: {}", build("ReserveVaultV3").hash());
    println("F04_VERIFIER_CODE_HASH: {}", build("SettlementAttestationVerifierV3").hash());
}
