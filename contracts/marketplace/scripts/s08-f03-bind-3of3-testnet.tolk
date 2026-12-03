// Isolated 3/3 Testnet owner configuration only; never deploy or retry.
import "@acton/build"
import "@acton/env"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@contracts/MarketplaceReserveV3"
import "@contracts/ReserveCoordinatorV3"
import "@contracts/ReserveVaultV3"
import "@contracts/SettlementAttestationVerifierV3"
import "@contracts/types"
import "@wrappers/MarketplaceV2.gen"
import "@wrappers/NFTEscrowV2.gen"

fun main() {
    assert (env<bool>("V3_F03_TESTNET_BIND_APPROVED") ?? false) throw 821;
    val deployer = scripts.wallet("deployer");
    val expectedDeployer = env<address>("V3_TESTNET_DEPLOYER_ADDRESS");
    val treasury = env<address>("PLATFORM_TREASURY_ADDRESS");
    val key0 = env<int>("V3_VALIDATOR_0_PUBLIC_KEY");
    val key1 = env<int>("V3_VALIDATOR_1_PUBLIC_KEY");
    val key2 = env<int>("V3_VALIDATOR_2_PUBLIC_KEY");
    val nonce = env<int>("V3_TESTNET_CANDIDATE_NONCE");
    assert (expectedDeployer != null && deployer.address == expectedDeployer!) throw 821;
    assert (treasury != null && treasury! != deployer.address) throw 822;
    assert (nonce != null && nonce! == 20261203) throw 839;
    assert (key0 != null && key1 != null && key2 != null) throw 823;
    assert (
        key0! == 91583129736447748137358088811709055138823580345195037503481727538127505440433 &&
        key1! == 86538561694385596698203718321630176019928528025319316782943817652228733931955 &&
        key2! == 21426681939528249340441595822601297168026381293261918731440585434661929731111
    ) throw 823;
    assert (key0! != key1! && key0! != key2! && key1! != key2!) throw 823;

    val marketStorage = MarketplaceReserveStorageV3 {
        owner: deployer.address, escrow: deployer.address, escrowConfigured: false,
        nextProductId: 1, nextQueryId: nonce!, products: [], assetListings: [], queryToProduct: [],
        purchaseStorage: MarketplaceReservePurchaseStorageV3 {
            coordinator: deployer.address, coordinatorConfigured: false, reserves: [],
            schemaVersion: 3, treasury: treasury!, treasuryConfigured: false,
            nextOrderId: 1, nextOperationId: 1, refundQueryToProduct: [],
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
    val marketplace = MarketplaceV2 {
        address: AutoDeployAddress { workchain: 0, stateInit: marketState }.calculateAddress(),
        stateInit: marketState,
    };
    val escrow = NFTEscrowV2.fromStorage(NFTEscrowV2Storage {
        owner: deployer.address, marketplace: marketplace.address,
        records: [], assetToEscrow: [], nextEscrowId: 1, queryToEscrow: [],
        callbacks: NFTEscrowV2CallbackStorage {
            depositCallbacks: [],
            releaseStorage: NFTEscrowV2ReleaseCallbackStorage {
                pendingReleases: [], releaseCallbacks: [], releaseFailureCallbacks: [],
            }.toCell(),
            refundStorage: NFTEscrowV2RefundCallbackStorage {
                pendingRefunds: [], refundCallbacks: [],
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
            owner: deployer.address, marketplace: marketplace.address,
            networkGlobalId: -3, epoch: 1, threshold: 3,
            validatorKeys: keys, consumedStatements: [],
        }.toCell(),
    };
    val verifierDest = AutoDeployAddress { workchain: 0, stateInit: verifierState };
    val verifier = verifierDest.calculateAddress();
    val coordinatorState: ContractState = {
        code: build("ReserveCoordinatorV3"),
        data: ReserveCoordinatorStorageV3 {
            owner: deployer.address, marketplace: marketplace.address,
            verifier, networkGlobalId: -3,
            vaultCode: build("ReserveVaultV3"), bindings: [],
        }.toCell(),
    };
    val coordinatorDest = AutoDeployAddress { workchain: 0, stateInit: coordinatorState };
    val coordinator = coordinatorDest.calculateAddress();
    // Separate preflight/authorization MUST check these immutable addresses
    // against the offline F03-01 manifest and the current account state.
    println("F03_3OF3_CANDIDATE_MARKETPLACE: {}", marketplace.address);
    println("F03_3OF3_CANDIDATE_ESCROW: {}", escrow.address);
    println("F03_3OF3_CANDIDATE_VERIFIER: {}", verifier);
    println("F03_3OF3_CANDIDATE_COORDINATOR: {}", coordinator);
    println("F03_3OF3_CANDIDATE_VAULT_CODE_HASH: {}", build("ReserveVaultV3").hash());

    // The GitHub workflow MUST independently re-read all four Testnet account
    // states and verify exact prior code hashes immediately before EACH step.
    // The script sends at most ONE deployment message per invocation.
    assert (env<bool>("V3_F03_TESTNET_BROADCAST_SAFETY_ACCEPTED") ?? false) throw 821;
    assert ((env<int>("V3_F03_NETWORK_GLOBAL_ID") ?? 0) == -3) throw 821;
    assert ((env<int>("V3_F03_RUN_ATTEMPT") ?? 0) == 1) throw 821;
    assert ((env<int>("V3_F03_RUN_ID") ?? 0) > 0) throw 821;
    val step = env<int>("V3_F03_TESTNET_BIND_STEP");
    assert (step != null && step! >= 1 && step! <= 3) throw 821;
    val pinnedMarket = env<address>("F03_PINNED_MARKETPLACE_ADDRESS");
    val pinnedEscrow = env<address>("F03_PINNED_ESCROW_ADDRESS");
    val pinnedVerifier = env<address>("F03_PINNED_VERIFIER_ADDRESS");
    val pinnedCoordinator = env<address>("F03_PINNED_COORDINATOR_ADDRESS");
    assert (pinnedMarket != null && pinnedEscrow != null &&
            pinnedVerifier != null && pinnedCoordinator != null) throw 840;
    assert (pinnedMarket! == marketplace.address &&
            pinnedEscrow! == escrow.address &&
            pinnedVerifier! == verifier &&
            pinnedCoordinator! == coordinator) throw 840;


    assert (marketplace.ownerV2() == deployer.address) throw 843;
    assert (escrow.owner() == deployer.address && escrow.marketplace() == marketplace.address) throw 845;
    assert (net.runGetMethod<uint8>(verifier, "verifierThreshold") == 3) throw 846;
    assert (net.runGetMethod<int32>(verifier, "verifierNetwork") == -3) throw 846;
    assert (net.runGetMethod<uint32>(verifier, "verifierEpoch") == 1) throw 846;
    assert (net.runGetMethod<address>(coordinator, "reserveCoordinatorMarketplaceV3") == marketplace.address) throw 847;
    assert (net.runGetMethod<address>(coordinator, "reserveCoordinatorVerifierV3") == verifier) throw 847;
    val e = marketplace.escrowConfiguredV2();
    val t = marketplace.treasuryConfiguredV2();
    val c = net.runGetMethod<bool>(marketplace.address, "marketplaceReserveCoordinatorConfiguredV3");
    assert (e == (step! > 1) && t == (step! > 2) && !c) throw 844;
    if (e) { assert (marketplace.escrowV2() == escrow.address) throw 837; }
    if (t) { assert (marketplace.treasuryV2() == treasury!) throw 838; }
    if (step! == 1) {
        val result = net.send(deployer.address, createMessage({
            bounce: BounceMode.RichBounce, value: grams("0.05"), dest: marketplace.address,
            body: SetMarketplaceV2Escrow { escrow: escrow.address }.toCell(),
        }));
        result.waitForTrace();
        assert (marketplace.escrowConfiguredV2() && marketplace.escrowV2() == escrow.address) throw 831;
    } else if (step! == 2) {
        val result = marketplace.sendSetMarketplaceV2Treasury(deployer.address, treasury!, { value: grams("0.05") });
        result.waitForTrace();
        assert (marketplace.treasuryConfiguredV2() && marketplace.treasuryV2() == treasury!) throw 832;
    } else {
        val result = net.send(deployer.address, createMessage({
            bounce: BounceMode.RichBounce, value: grams("0.05"), dest: marketplace.address,
            body: SetReserveCoordinatorV3 { coordinator }.toCell(),
        }));
        result.waitForTrace();
        assert (net.runGetMethod<bool>(marketplace.address, "marketplaceReserveCoordinatorConfiguredV3")) throw 836;
        assert (net.runGetMethod<address>(marketplace.address, "marketplaceReserveCoordinatorV3") == coordinator) throw 836;
    }
    println("F03_BIND_STEP_VERIFIED: {}", step!);
}
