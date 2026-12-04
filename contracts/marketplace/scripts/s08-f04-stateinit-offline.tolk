// F04 candidate-only StateInit derivation. No wallet, network, signing or deployment.
import "@acton/build"
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@contracts/MarketplaceReserveV3"
import "@contracts/ReserveCoordinatorV3"
import "@contracts/ReserveVaultV3"
import "@contracts/SettlementAttestationVerifierV3"
import "@contracts/types"
import "@wrappers/MarketplaceV2.gen"
import "@wrappers/NFTEscrowV2.gen"

// Canonical TON StateInit: absent split depth and special, present code
// and data references, empty library. Keep the historical wrapper hashes
// for archived evidence; report the canonical hashes separately.
fun canonicalStateInitHash(state: ContractState): int {
    return beginCell().storeUint(6, 5).storeRef(state.code).storeRef(state.data).endCell().hash();
}

fun main() {
    val deployer = env<address>("V3_MAINNET_DEPLOYER_ADDRESS");
    val treasury = env<address>("PLATFORM_TREASURY_ADDRESS");
    val key0 = env<int>("V3_VALIDATOR_0_PUBLIC_KEY");
    val key1 = env<int>("V3_VALIDATOR_1_PUBLIC_KEY");
    val key2 = env<int>("V3_VALIDATOR_2_PUBLIC_KEY");
    val nonce = env<int>("V3_MAINNET_DEPLOYMENT_NONCE");
    assert (deployer != null && treasury != null && deployer != treasury) throw 822;
    assert (key0 != null && key1 != null && key2 != null) throw 823;
    assert (key0! > 0 && key1! > 0 && key2! > 0) throw 823;
    assert (key0! != key1! && key0! != key2! && key1! != key2!) throw 823;
    assert (nonce != null && nonce! > 0 && nonce! < 9223372036854775807) throw 839;

    val marketStorage = MarketplaceReserveStorageV3 {
        owner: deployer!,
        escrow: deployer!,
        escrowConfigured: false,
        nextProductId: 1,
        nextQueryId: nonce!,
        products: [],
        assetListings: [],
        queryToProduct: [],
        purchaseStorage: MarketplaceReservePurchaseStorageV3 {
            coordinator: deployer!,
            coordinatorConfigured: false,
            reserves: [],
            schemaVersion: 3,
            treasury: treasury!,
            treasuryConfigured: false,
            nextOrderId: 1,
            nextOperationId: 1,
            refundQueryToProduct: [],
            orders: MarketplaceV2OrderStorage {
                orders: [], productToOrder: [], paymentQueryToOrder: [], refundQueryToOrder: [],
            }.toCell(),
            payoutStorage: MarketplaceV2PayoutStorage {
                payouts: [], payoutQueryToOperation: [],
            }.toCell(),
        }.toCell(),
    };
    val marketState: ContractState = {
        code: build("MarketplaceReserveV3"), data: marketStorage.toCell(),
    };
    val marketAddress = AutoDeployAddress {
        workchain: 0, stateInit: marketState,
    }.calculateAddress();
    val escrow = NFTEscrowV2.fromStorage(NFTEscrowV2Storage {
        owner: deployer!,
        marketplace: marketAddress,
        records: [],
        assetToEscrow: [],
        nextEscrowId: 1,
        queryToEscrow: [],
        callbacks: NFTEscrowV2CallbackStorage {
            depositCallbacks: [],
            releaseStorage: NFTEscrowV2ReleaseCallbackStorage {
                pendingReleases: [],
                releaseCallbacks: [],
                releaseFailureCallbacks: [],
            }.toCell(),
            refundStorage: NFTEscrowV2RefundCallbackStorage {
                pendingRefunds: [],
                refundCallbacks: [],
            }.toCell(),
            collectionStorage: NFTEscrowV2CollectionStorage {
                collections: [], collectionItemCodes: [],
            }.toCell(),
        }.toCell(),
    });
    var keys: map<uint8, uint256> = [];
    keys.set(0, key0! as uint256);
    keys.set(1, key1! as uint256);
    keys.set(2, key2! as uint256);
    val verifierState: ContractState = {
        code: build("SettlementAttestationVerifierV3"),
        data: SettlementVerifierStorageV3 {
            owner: deployer!, marketplace: marketAddress,
            networkGlobalId: -239, epoch: 1, threshold: 3,
            validatorKeys: keys, consumedStatements: [],
        }.toCell(),
    };
    val verifierAddress = AutoDeployAddress {
        workchain: 0, stateInit: verifierState,
    }.calculateAddress();
    val coordinatorState: ContractState = {
        code: build("ReserveCoordinatorV3"),
        data: ReserveCoordinatorStorageV3 {
            owner: deployer!, marketplace: marketAddress,
            verifier: verifierAddress, networkGlobalId: -239,
            vaultCode: build("ReserveVaultV3"), bindings: [],
        }.toCell(),
    };
    val coordinatorAddress = AutoDeployAddress {
        workchain: 0, stateInit: coordinatorState,
    }.calculateAddress();

    println("F04_NETWORK_GLOBAL_ID: -239");
    println("F04_THRESHOLD: 3");
    println("F04_MARKETPLACE_STATEINIT_HASH: {}", marketState.toCell().hash());
    val escrowState = escrow.stateInit!!;
    println("F04_ESCROW_STATEINIT_HASH: {}", escrowState.toCell().hash());
    println("F04_VERIFIER_STATEINIT_HASH: {}", verifierState.toCell().hash());
    println("F04_COORDINATOR_STATEINIT_HASH: {}", coordinatorState.toCell().hash());
    println("F04_MARKETPLACE_ADDRESS: {}", marketAddress);
    println("F04_ESCROW_ADDRESS: {}", escrow.address);
    println("F04_VERIFIER_ADDRESS: {}", verifierAddress);
    println("F04_COORDINATOR_ADDRESS: {}", coordinatorAddress);
    println("S09_MARKETPLACE_CANONICAL_STATEINIT_HASH: {}", canonicalStateInitHash(marketState));
    println("S09_ESCROW_CANONICAL_STATEINIT_HASH: {}", canonicalStateInitHash(escrowState));
    println("S09_VERIFIER_CANONICAL_STATEINIT_HASH: {}", canonicalStateInitHash(verifierState));
    println("S09_COORDINATOR_CANONICAL_STATEINIT_HASH: {}", canonicalStateInitHash(coordinatorState));
    println("F04_RELEASE_GATE: NO_GO");
}
