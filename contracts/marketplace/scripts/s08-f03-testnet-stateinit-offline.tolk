// F03-01 testnet-only StateInit derivation. No wallet, network, signing or deployment.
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

fun main() {
    val deployer = env<address>("V3_TESTNET_DEPLOYER_ADDRESS");
    val treasury = env<address>("PLATFORM_TREASURY_ADDRESS");
    val key0 = env<int>("V3_VALIDATOR_0_PUBLIC_KEY");
    val key1 = env<int>("V3_VALIDATOR_1_PUBLIC_KEY");
    val key2 = env<int>("V3_VALIDATOR_2_PUBLIC_KEY");
    val nonce = env<int>("V3_TESTNET_CANDIDATE_NONCE");
    assert (deployer != null && treasury != null && deployer != treasury) throw 822;
    assert (key0 != null && key1 != null && key2 != null) throw 823;
    assert (key0! == 91583129736447748137358088811709055138823580345195037503481727538127505440433 &&
            key1! == 86538561694385596698203718321630176019928528025319316782943817652228733931955 &&
            key2! == 21426681939528249340441595822601297168026381293261918731440585434661929731111) throw 823;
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
    val escrowStorage = NFTEscrowV2Storage {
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
    };
    val escrow = NFTEscrowV2.fromStorage(escrowStorage);
    var keys: map<uint8, uint256> = [];
    keys.set(0, key0! as uint256);
    keys.set(1, key1! as uint256);
    keys.set(2, key2! as uint256);
    val verifierStorage = SettlementVerifierStorageV3 {
            owner: deployer!, marketplace: marketAddress,
            networkGlobalId: -3, epoch: 1, threshold: 3,
            validatorKeys: keys, consumedStatements: [],
    };
    val verifierState: ContractState = {
        code: build("SettlementAttestationVerifierV3"), data: verifierStorage.toCell(),
    };
    val verifierAddress = AutoDeployAddress {
        workchain: 0, stateInit: verifierState,
    }.calculateAddress();
    val coordinatorStorage = ReserveCoordinatorStorageV3 {
            owner: deployer!, marketplace: marketAddress,
            verifier: verifierAddress, networkGlobalId: -3,
            vaultCode: build("ReserveVaultV3"), bindings: [],
    };
    val coordinatorState: ContractState = {
        code: build("ReserveCoordinatorV3"), data: coordinatorStorage.toCell(),
    };
    val coordinatorAddress = AutoDeployAddress {
        workchain: 0, stateInit: coordinatorState,
    }.calculateAddress();

    // F03-02: verify immutable cross-contract candidate topology before any
    // testnet deployment. Marketplace's owner-configured one-time links remain
    // unset until explicit, separately approved testnet configuration.
    assert (escrowStorage.marketplace == marketAddress) throw 840;
    assert (verifierStorage.marketplace == marketAddress &&
            verifierStorage.networkGlobalId == -3 &&
            verifierStorage.threshold == 3 &&
            verifierStorage.epoch == 1) throw 840;
    assert (coordinatorStorage.marketplace == marketAddress &&
            coordinatorStorage.verifier == verifierAddress &&
            coordinatorStorage.networkGlobalId == -3 &&
            coordinatorStorage.vaultCode.hash() == build("ReserveVaultV3").hash()) throw 840;
    assert (!marketStorage.escrowConfigured && marketStorage.escrow == deployer!) throw 840;
    println("F03_TESTNET_BINDING_ESCROW_MARKETPLACE: {}", escrowStorage.marketplace);
    println("F03_TESTNET_BINDING_VERIFIER_MARKETPLACE: {}", verifierStorage.marketplace);
    println("F03_TESTNET_BINDING_COORDINATOR_MARKETPLACE: {}", coordinatorStorage.marketplace);
    println("F03_TESTNET_BINDING_COORDINATOR_VERIFIER: {}", coordinatorStorage.verifier);
    println("F03_TESTNET_BINDING_COORDINATOR_VAULT_CODE_HASH: {}", coordinatorStorage.vaultCode.hash());
    println("F03_TESTNET_MARKETPLACE_ESCROW_PENDING_CONFIGURATION: true");
    println("F03_TESTNET_MARKETPLACE_COORDINATOR_PENDING_CONFIGURATION: true");
    println("F03_TESTNET_MARKETPLACE_TREASURY_PENDING_CONFIGURATION: true");
    println("F03_TESTNET_BINDING_RELEASE_GATE: NO_GO");

    // Canonical TON StateInit TL-B: no split depth, no special,
    // code and data present by reference, empty library dictionary.
    val canonicalMarket = beginCell().storeUint(6, 5).storeRef(marketState.code).storeRef(marketState.data).endCell();
    val canonicalVerifier = beginCell().storeUint(6, 5).storeRef(verifierState.code).storeRef(verifierState.data).endCell();
    val canonicalCoordinator = beginCell().storeUint(6, 5).storeRef(coordinatorState.code).storeRef(coordinatorState.data).endCell();
    val escrowState = escrow.stateInit!!;
    val canonicalEscrow = beginCell().storeUint(6, 5).storeRef(escrowState.code).storeRef(escrowState.data).endCell();
    println("F03_TESTNET_MARKETPLACE_CANONICAL_HASH: {}", canonicalMarket.hash());
    println("F03_TESTNET_ESCROW_CANONICAL_HASH: {}", canonicalEscrow.hash());
    println("F03_TESTNET_VERIFIER_CANONICAL_HASH: {}", canonicalVerifier.hash());
    println("F03_TESTNET_COORDINATOR_CANONICAL_HASH: {}", canonicalCoordinator.hash());
    println("F03_TESTNET_MARKETPLACE_CODE_HASH: {}", marketState.code.hash());
    println("F03_TESTNET_ESCROW_CODE_HASH: {}", escrowState.code.hash());
    println("F03_TESTNET_VERIFIER_CODE_HASH: {}", verifierState.code.hash());
    println("F03_TESTNET_COORDINATOR_CODE_HASH: {}", coordinatorState.code.hash());
    println("F03_TESTNET_VAULT_CODE_HASH: {}", build("ReserveVaultV3").hash());
    println("F03_TESTNET_NETWORK_GLOBAL_ID: -3");
    println("F03_TESTNET_THRESHOLD: 3");
    println("F03_TESTNET_MARKETPLACE_STATEINIT_HASH: {}", marketState.toCell().hash());
    println("F03_TESTNET_ESCROW_STATEINIT_HASH: {}", escrowState.toCell().hash());
    println("F03_TESTNET_VERIFIER_STATEINIT_HASH: {}", verifierState.toCell().hash());
    println("F03_TESTNET_COORDINATOR_STATEINIT_HASH: {}", coordinatorState.toCell().hash());
    println("F03_TESTNET_MARKETPLACE_ADDRESS: {}", marketAddress);
    println("F03_TESTNET_ESCROW_ADDRESS: {}", escrow.address);
    println("F03_TESTNET_VERIFIER_ADDRESS: {}", verifierAddress);
    println("F03_TESTNET_COORDINATOR_ADDRESS: {}", coordinatorAddress);
    println("F03_TESTNET_RELEASE_GATE: NO_GO");
}
