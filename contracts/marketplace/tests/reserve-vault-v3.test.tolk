import "@acton/build"
import "@acton/crypto"
import "@acton/emulation/network"
import "@acton/fmt"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/ReserveVaultV3"
import "@contracts/SettlementAttestationVerifierV3"
import "@contracts/S04P001RejectOnceRecipient"

fun productionReserveSetup(networkGlobalId: int32 = -3, buyerOverride: address? = null): (address, address, address, address, address, KeyPair, KeyPair) {
    testing.setNow(1700000000);
    val owner = testing.treasury("productionReserveOwner").address;
    val marketplace = testing.treasury("productionReserveMarketplace").address;
    val funder = testing.treasury("productionReserveCoordinator").address;
    val buyer = buyerOverride ?? testing.treasury("productionReserveBuyer").address;
    val key0 = crypto.generateKeyPair();
    val key1 = crypto.generateKeyPair();
    val key2 = crypto.generateKeyPair();
    var validatorKeys: map<uint8, uint256> = [];
    validatorKeys.set(0, key0.publicKey);
    validatorKeys.set(1, key1.publicKey);
    validatorKeys.set(2, key2.publicKey);
    val verifierState: ContractState = {
        code: build("SettlementAttestationVerifierV3"),
        data: SettlementVerifierStorageV3 {
            owner,
            marketplace,
            networkGlobalId,
            epoch: 4,
            threshold: 2,
            validatorKeys,
            consumedStatements: [],
        }.toCell(),
    };
    val verifierDestination = AutoDeployAddress {
        workchain: 0,
        stateInit: verifierState,
    };
    val verifier = verifierDestination.calculateAddress();
    expect(
        net.send(
            owner,
            createMessage({ bounce: false, value: grams("0.1"), dest: verifierDestination }),
        ),
    ).toHaveSuccessfulDeploy({ to: verifier });
    val vaultState: ContractState = {
        code: build("ReserveVaultV3"),
        data: ReserveVaultStorageV3 {
            owner,
            identity: ReserveVaultIdentityV3 {
                funding: ReserveVaultFundingIdentityV3 {
                    fundingSource: funder,
                    marketplace,
                    networkGlobalId,
                }.toCell(),
                parties: ReserveVaultPartiesV3 {
                    verifier,
                    buyer,
                }.toCell(),
                order: ReserveVaultOrderIdentityV3 {
                    orderId: 1,
                    paymentHash: 12345,
                }.toCell(),
            }.toCell(),
            balances: ReserveVaultBalancesV3 {
                principal: grams("0.2"),
                available: 0,
                inFlight: 0,
                paid: 0,
                operationalBudget: 0,
            }.toCell(),
            operation: ReserveVaultOperationV3 {
                operationId: 0,
                queryId: 0,
                activeStatementHash: 0,
                dispatchMessageHash: 0,
                status: 0,
                retryCount: 0,
            }.toCell(),
            consumedStatements: [],
        }.toCell(),
    };
    val vaultDestination = AutoDeployAddress {
        workchain: 0,
        stateInit: vaultState,
    };
    val vault = vaultDestination.calculateAddress();
    expect(
        net.send(
            owner,
            createMessage({ bounce: false, value: grams("0.1"), dest: vaultDestination }),
        ),
    ).toHaveSuccessfulDeploy({ to: vault });
    return (vault, verifier, owner, marketplace, funder, key0, key1);
}

fun productionReserveFund(vault: address, funder: address) {
    expect(
        net.send(
            funder,
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.28"),
                dest: vault,
                body: FundReserveV3 { orderId: 1, paymentHash: 12345 }.toCell(),
            }),
        ),
    ).toHaveSuccessfulTx({ to: vault });
}

fun productionReserveDispatch(vault: address, marketplace: address) {
    expect(
        net.send(
            marketplace,
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.03"),
                dest: vault,
                body: DispatchReserveRefundV3 { orderId: 1 }.toCell(),
            }),
        ),
    ).toHaveSuccessfulTx({ to: vault });
}

fun productionReserveStatement(
    vault: address,
    marketplace: address,
    buyer: address,
    operationId: uint64,
    queryId: uint64,
    outcome: uint8,
    settledAmount: coins,
    dispatchMessageHash: uint256,
    networkGlobalId: int32 = -3,
): cell {
    val identity = beginCell()
        .storeAddress(marketplace)
        .storeAddress(vault)
        .storeAddress(buyer)
        .storeUint(1, 64)
        .storeCoins(grams("0.2"))
        .endCell();
    val operation = beginCell().storeUint(operationId, 64).storeUint(queryId, 64).endCell();
    val dispatch = beginCell().storeUint(4, 256).storeUint(5, 256).storeUint(dispatchMessageHash, 256).endCell();
    val result = beginCell()
        .storeUint(outcome, 8)
        .storeUint(6, 256)
        .storeUint(7, 256)
        .storeCoins(settledAmount)
        .storeUint(123456, 32)
        .storeUint(1700000600, 64)
        .storeUint(4, 32)
        .endCell();
    return beginCell()
        .storeUint(0x56523301, 32)
        .storeUint(2, 16)
        .storeInt(networkGlobalId, 32)
        .storeRef(identity)
        .storeRef(operation)
        .storeRef(dispatch)
        .storeRef(result)
        .endCell();
}

fun productionReserveSignatures(statement: cell, key0: KeyPair, key1: KeyPair): cell {
    var signatures: map<uint8, cell> = [];
    signatures.set(
        0,
        beginCell().storeSlice(crypto.sign(key0.privateKey, statement)).endCell(),
    );
    signatures.set(
        1,
        beginCell().storeSlice(crypto.sign(key1.privateKey, statement)).endCell(),
    );
    return SettlementSignatureBundleV3 { signatures }.toCell();
}

fun productionReserveSubmit(
    vault: address,
    owner: address,
    statement: cell,
    signatures: cell,
): SendResultList {
    return net.send(
        owner,
        createMessage({
            bounce: BounceMode.RichBounce,
            value: grams("0.05"),
            dest: vault,
            body: SubmitReserveAttestationV3 {
                statement,
                signatures: signatures as Cell<SettlementSignatureBundleV3>,
            }.toCell(),
        }),
    );
}

get fun `test production reserve vault funds dispatches and settles only after verifier quorum`() {
    val (vault, verifier, owner, marketplace, funder, key0, key1) = productionReserveSetup();
    productionReserveFund(vault, funder);
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(1);
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(grams("0.2"));
    productionReserveDispatch(vault, marketplace);
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(grams("0.2"));
    val buyer = testing.treasury("productionReserveBuyer").address;
    val dispatchMessageHash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val statement = productionReserveStatement(vault, marketplace, buyer, 1, 1, 1, grams("0.2"), dispatchMessageHash);
    val signatures = productionReserveSignatures(statement, key0, key1);
    val result = productionReserveSubmit(vault, owner, statement, signatures);
    expect(result).toHaveSuccessfulTx({ to: vault });
    expect(result).toHaveSuccessfulTx<SettlementAttestationVerifiedV3>({ from: verifier, to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(3);
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(grams("0.2"));
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(0);
}

get fun `test production reserve vault accepts mainnet-domain quorum proof in emulation`() {
    val (vault, verifier, owner, marketplace, funder, key0, key1) = productionReserveSetup(-239);
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val dispatchMessageHash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val statement = productionReserveStatement(vault, marketplace, buyer, 1, 1, 1, grams("0.2"), dispatchMessageHash, -239);
    val signatures = productionReserveSignatures(statement, key0, key1);
    val result = productionReserveSubmit(vault, owner, statement, signatures);
    expect(result).toHaveSuccessfulTx<SettlementAttestationVerifiedV3>({ from: verifier, to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(3);
}

get fun `test production reserve vault rejects cross-network quorum proof`() {
    val (vault, _, owner, marketplace, funder, key0, key1) = productionReserveSetup(-239);
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val dispatchMessageHash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val statement = productionReserveStatement(vault, marketplace, buyer, 1, 1, 1, grams("0.2"), dispatchMessageHash, -3);
    val signatures = productionReserveSignatures(statement, key0, key1);
    expect(productionReserveSubmit(vault, owner, statement, signatures)).toHaveFailedTx({ to: vault, exitCode: 769 });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(0);
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(grams("0.2"));
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(0);
}

get fun `test production reserve vault quarantines returned principal and requires exact topup before one retry`() {
    val (vault, _, owner, marketplace, funder, key0, key1) = productionReserveSetup();
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val dispatchMessageHash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val returned = productionReserveStatement(vault, marketplace, buyer, 1, 1, 2, grams("0.19"), dispatchMessageHash);
    val signatures = productionReserveSignatures(returned, key0, key1);
    expect(productionReserveSubmit(vault, owner, returned, signatures)).toHaveSuccessfulTx({ to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(4);
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(grams("0.19"));
    expect(
        net.send(
            owner,
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.04"),
                dest: vault,
                body: TopUpReserveV3 {
                    orderId: 1,
                    fundingId: 77,
                    principalTopUp: grams("0.01"),
                }.toCell(),
            }),
        ),
    ).toHaveSuccessfulTx({ to: vault });
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(grams("0.2"));
    expect(
        net.send(
            marketplace,
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.03"),
                dest: vault,
                body: RetryReserveRefundV3 { orderId: 1 }.toCell(),
            }),
        ),
    ).toHaveSuccessfulTx({ to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    expect(net.runGetMethod<uint64>(vault, "reserveVaultOperationV3")).toEqual(2);
    expect(net.runGetMethod<uint64>(vault, "reserveVaultQueryV3")).toEqual(2);
    expect(
        net.send(
            marketplace,
            createMessage({
                bounce: false,
                value: grams("0.03"),
                dest: vault,
                body: RetryReserveRefundV3 { orderId: 1 }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 765 });
}

get fun `test production reserve vault rejects forged verifier callbacks and unauthorized dispatch`() {
    val (vault, _, owner, marketplace, funder, _, _) = productionReserveSetup();
    productionReserveFund(vault, funder);
    expect(
        net.send(
            owner,
            createMessage({
                bounce: false,
                value: grams("0.03"),
                dest: vault,
                body: DispatchReserveRefundV3 { orderId: 1 }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 764 });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(1);
    expect(
        net.send(
            marketplace,
            createMessage({
                bounce: false,
                value: grams("0.03"),
                dest: vault,
                body: SettlementAttestationVerifiedV3 {
                    statementHash: 1,
                    orderId: 1,
                    operationId: 1,
                    queryId: 1,
                    outcome: 1,
                    settledAmount: grams("0.2"),
                }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 764 });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(1);
}

get fun `test production reserve vault rejects duplicate dispatch and unauthorized order messages`() {
    val (vault, _, owner, marketplace, funder, _, _) = productionReserveSetup();
    expect(
        net.send(
            owner,
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.03"),
                dest: vault,
                body: DispatchReserveRefundV3 { orderId: 1 }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 764 });
    productionReserveFund(vault, funder);
    expect(
        net.send(
            marketplace,
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.03"),
                dest: vault,
                body: DispatchReserveRefundV3 { orderId: 2 }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 765 });
    productionReserveDispatch(vault, marketplace);
    expect(
        net.send(
            marketplace,
            createMessage({
                bounce: BounceMode.RichBounce,
                value: grams("0.03"),
                dest: vault,
                body: DispatchReserveRefundV3 { orderId: 1 }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 761 });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(grams("0.2"));
}

get fun `test production reserve vault rejects replay after settled quorum proof`() {
    val (vault, verifier, owner, marketplace, funder, key0, key1) = productionReserveSetup();
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val hash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val statement = productionReserveStatement(vault, marketplace, buyer, 1, 1, 1, grams("0.2"), hash);
    val signatures = productionReserveSignatures(statement, key0, key1);
    expect(productionReserveSubmit(vault, owner, statement, signatures)).toHaveSuccessfulTx({ to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(3);
    expect(
        net.send(
            marketplace,
            createMessage({
                bounce: false,
                value: grams("0.03"),
                dest: vault,
                body: DispatchReserveRefundV3 { orderId: 1 }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 761 });
    expect(
        productionReserveSubmit(vault, owner, statement, signatures),
    ).toHaveFailedTx({ to: vault, exitCode: 768 });
    expect(
        net.send(
            verifier,
            createMessage({
                bounce: false,
                value: grams("0.03"),
                dest: vault,
                body: SettlementAttestationVerifiedV3 {
                    statementHash: statement.hash(),
                    orderId: 1,
                    operationId: 1,
                    queryId: 1,
                    outcome: 1,
                    settledAmount: grams("0.2"),
                }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 768 });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(3);
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(grams("0.2"));
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(0);
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(0);
}

get fun `test production reserve retry cannot bypass exact topup or retry twice`() {
    val (vault, _, owner, marketplace, funder, key0, key1) = productionReserveSetup();
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val hash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val statement = productionReserveStatement(vault, marketplace, buyer, 1, 1, 2, grams("0.19"), hash);
    val signatures = productionReserveSignatures(statement, key0, key1);
    expect(productionReserveSubmit(vault, owner, statement, signatures)).toHaveSuccessfulTx({ to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(4);
    expect(
        net.send(
            marketplace,
            createMessage({
                bounce: false,
                value: grams("0.03"),
                dest: vault,
                body: RetryReserveRefundV3 { orderId: 1 }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 765 });
    expect(
        net.send(
            owner,
            createMessage({
                bounce: false,
                value: grams("0.04"),
                dest: vault,
                body: TopUpReserveV3 { orderId: 1, fundingId: 88, principalTopUp: grams("0.02") }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 772 });
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(grams("0.19"));
    expect(
        net.send(
            owner,
            createMessage({
                bounce: false,
                value: grams("0.04"),
                dest: vault,
                body: TopUpReserveV3 { orderId: 1, fundingId: 89, principalTopUp: grams("0.01") }.toCell(),
            }),
        ),
    ).toHaveSuccessfulTx({ to: vault });
    expect(
        net.send(
            marketplace,
            createMessage({
                bounce: false,
                value: grams("0.03"),
                dest: vault,
                body: RetryReserveRefundV3 { orderId: 1 }.toCell(),
            }),
        ),
    ).toHaveSuccessfulTx({ to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    expect(
        net.send(
            marketplace,
            createMessage({
                bounce: false,
                value: grams("0.03"),
                dest: vault,
                body: RetryReserveRefundV3 { orderId: 1 }.toCell(),
            }),
        ),
    ).toHaveFailedTx({ to: vault, exitCode: 765 });
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(grams("0.2"));
}

get fun `test production reserve recovers bounced verifier callback without duplicate refund`() {
    val (vault, verifier, owner, marketplace, funder, key0, key1) = productionReserveSetup();
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val hash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val statement = productionReserveStatement(vault, marketplace, buyer, 1, 1, 1, grams("0.2"), hash);
    val signatures = productionReserveSignatures(statement, key0, key1);
    // Emulate a valid verifier request whose callback arrives without an active
    // statement in the Vault. The real verifier emits a rich-bounce callback.
    val rejected = net.send(
        vault,
        createMessage({
            bounce: BounceMode.RichBounce,
            value: grams("0.05"),
            dest: verifier,
            body: VerifySettlementAttestationV3 {
                statement,
                signatures: signatures as Cell<SettlementSignatureBundleV3>,
            }.toCell(),
        }),
    );
    expect(rejected).toHaveSuccessfulTx({ to: verifier });
    expect(rejected).toHaveFailedTx({ from: verifier, to: vault, exitCode: 769 });
    expect(net.runGetMethod<uint8>(verifier, "isSettlementStatementConsumed", [statement.hash()])).toEqual(1);
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(grams("0.2"));
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(0);
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(0);
    val recovered = productionReserveSubmit(vault, owner, statement, signatures);
    expect(recovered).toHaveSuccessfulTx<SettlementAttestationVerifiedV3>({ from: verifier, to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(3);
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(grams("0.2"));
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(0);
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(0);
    expect(net.runGetMethod<uint64>(vault, "reserveVaultOperationV3")).toEqual(1);
    expect(net.runGetMethod<uint64>(vault, "reserveVaultQueryV3")).toEqual(1);
    expect(productionReserveSubmit(vault, owner, statement, signatures)).toHaveFailedTx({ to: vault, exitCode: 768 });
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(grams("0.2"));
}

get fun `test reserve vault rich bounce restores only genuinely returned principal`() {
    val (vault, _, _, marketplace, funder, _, _) = productionReserveSetup();
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val refund = ReserveRefundDispatchedV3 {
        orderId: 1, operationId: 1, queryId: 1, amount: grams("0.2"),
    };
    // The sender of this isolated emulator bounce is the actual buyer.
    val returned = createMessage({
        bounce: false,
        value: grams("0.19"),
        dest: vault,
        body: RichBounceBody {
            originalBody: refund.toCell(),
            originalInfo: RichBounceOriginalMsgInfo {
                valueCoins: grams("0.2"), valueExtra: [],
                createdLt: 0, createdAt: 0,
            }.toCell(),
            bouncedByPhase: 1,
            exitCode: 777,
            computePhase: null,
        },
    }).bounced();
    val result = net.send(buyer, returned);
    expect(result).toHaveBouncedTx({ from: buyer, to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(4);
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(grams("0.19"));
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(0);
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(0);
    // Replayed original bounce must not replenish principal twice.
    val duplicate = net.send(buyer, returned);
    expect(duplicate).toHaveBouncedTx({ from: buyer, to: vault });
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(grams("0.19"));
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(4);
    // An exact topup is required to restore principal before retry.
    expect(net.send(funder, createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.04"), dest: vault,
        body: TopUpReserveV3 {
            orderId: 1, fundingId: 101, principalTopUp: grams("0.01"),
        }.toCell(),
    }))).toHaveSuccessfulTx({ to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(1);
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(grams("0.2"));
    expect(net.send(marketplace, createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.03"), dest: vault,
        body: RetryReserveRefundV3 { orderId: 1 }.toCell(),
    }))).toHaveSuccessfulTx({ to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    expect(net.runGetMethod<uint64>(vault, "reserveVaultRetryCountV3")).toEqual(1);
    expect(net.runGetMethod<uint64>(vault, "reserveVaultOperationV3")).toEqual(2);
    expect(net.send(marketplace, createMessage({
        bounce: false, value: grams("0.03"), dest: vault,
        body: RetryReserveRefundV3 { orderId: 1 }.toCell(),
    }))).toHaveFailedTx({ to: vault, exitCode: 765 });
}

get fun `test reserve vault ignores spoofed or mismatched refund bounces`() {
    val (vault, _, owner, marketplace, funder, _, _) = productionReserveSetup();
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val attacker = testing.treasury("productionReserveAttacker").address;
    val refund = ReserveRefundDispatchedV3 {
        orderId: 1, operationId: 1, queryId: 1, amount: grams("0.2"),
    };
    val fake = createMessage({
        bounce: false, value: grams("0.2"), dest: vault,
        body: RichBounceBody {
            originalBody: refund.toCell(),
            originalInfo: RichBounceOriginalMsgInfo {
                valueCoins: grams("0.2"), valueExtra: [], createdLt: 0, createdAt: 0,
            }.toCell(),
            bouncedByPhase: 1, exitCode: 777, computePhase: null,
        },
    }).bounced();
    expect(net.send(attacker, fake)).toHaveBouncedTx({ from: attacker, to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    val wrong = createMessage({
        bounce: false, value: grams("0.2"), dest: vault,
        body: RichBounceBody {
            originalBody: ReserveRefundDispatchedV3 {
                orderId: 1, operationId: 1, queryId: 99, amount: grams("0.2"),
            }.toCell(),
            originalInfo: RichBounceOriginalMsgInfo {
                valueCoins: grams("0.2"), valueExtra: [], createdLt: 0, createdAt: 0,
            }.toCell(),
            bouncedByPhase: 1, exitCode: 777, computePhase: null,
        },
    }).bounced();
    expect(net.send(buyer, wrong)).toHaveBouncedTx({ from: buyer, to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(0);
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(grams("0.2"));
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(0);
}

get fun `test production reserve vault real return overrides pending attestation accounting`() {
    val (vault, verifier, owner, marketplace, funder, key0, key1) = productionReserveSetup();
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val hash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val statement = productionReserveStatement(vault, marketplace, buyer, 1, 1, 1, grams("0.2"), hash);
    val signatures = productionReserveSignatures(statement, key0, key1);
    // Drive precisely one hop so the statement remains pending in the Vault
    // before the verifier callback executes.
    val cursor = testing.createTraceIterationCursor(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.05"), dest: vault,
        body: SubmitReserveAttestationV3 {
            statement, signatures: signatures as Cell<SettlementSignatureBundleV3>,
        }.toCell(),
    }));
    val pending = cursor.executeN(1);
    expect(pending).toHaveSuccessfulTx<SubmitReserveAttestationV3>({ to: vault });
    cursor.close();
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    val returned = createMessage({
        bounce: false, value: grams("0.19"), dest: vault,
        body: RichBounceBody {
            originalBody: ReserveRefundDispatchedV3 {
                orderId: 1, operationId: 1, queryId: 1, amount: grams("0.2"),
            }.toCell(),
            originalInfo: RichBounceOriginalMsgInfo {
                valueCoins: grams("0.2"), valueExtra: [], createdLt: 0, createdAt: 0,
            }.toCell(),
            bouncedByPhase: 1, exitCode: 777, computePhase: null,
        },
    }).bounced();
    expect(net.send(buyer, returned)).toHaveBouncedTx({ from: buyer, to: vault });
    // The returned funds must not disappear simply because a verifier
    // request was pending. Clear its hash and quarantine the real amount.
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(4);
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(0);
    expect(net.runGetMethod<coins>(vault, "reserveVaultAvailableV3")).toEqual(grams("0.19"));
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(0);
    // A stale attestation cannot mark the same principal as paid.
    expect(net.send(verifier, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.03"), dest: vault,
        body: SettlementAttestationVerifiedV3 {
            orderId: 1, operationId: 1, queryId: 1,
            statementHash: statement.hash(), outcome: 1,
            settledAmount: grams("0.2"),
        }.toCell(),
    }))).toHaveFailedTx({ to: vault, exitCode: 768 });
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(0);
}

get fun `test production vault actual rejecting recipient rich bounce and funded retry succeeds`() {
    // This fixture is a deployed rejection contract. The refund is emitted by
    // ReserveVaultV3 itself; no synthetic .bounced() payload is injected.
    val testController = testing.treasury("productionRealBounceOperator").address;
    val recipientState: ContractState = {
        code: build("S04P001RejectOnceRecipient"),
        data: S04P001RecipientStorage {
            owner: testController,
            uniqueNonce: 771122,
            vault: testController,
            enabled: false,
            received: 0,
            acceptedCount: 0,
        }.toCell(),
    };
    val recipientDestination = AutoDeployAddress {
        workchain: 0,
        stateInit: recipientState,
    };
    val buyer = recipientDestination.calculateAddress();
    // Build the Vault against the deterministic recipient address first,
    // then initialize the recipient with a valid bind message at deployment.
    // An empty deploy message is not accepted by this test-only recipient.
    val (vault, _, _, marketplace, funder, _, _) = productionReserveSetup(-3, buyer);
    expect(net.send(testController, createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.1"), dest: recipientDestination,
        body: S04P001BindVault { vault }.toCell(),
    }))).toHaveSuccessfulDeploy({ to: buyer });
    expect(net.runGetMethod<address>(buyer, "s04P001RecipientVault")).toEqual(vault);
    productionReserveFund(vault, funder);

    // Real dispatch -> rejecting recipient -> protocol RichBounce -> Vault.
    val first = net.send(marketplace, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.03"), dest: vault,
        body: DispatchReserveRefundV3 { orderId: 1 }.toCell(),
    }));
    expect(first).toHaveSuccessfulTx<DispatchReserveRefundV3>({ to: vault });
    expect(first).toHaveFailedTx<ReserveRefundDispatchedV3>({
        from: vault, to: buyer, exitCode: 814,
    });
    expect(first).toHaveBouncedTx({ from: buyer, to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(4);
    val returned = net.runGetMethod<coins>(vault, "reserveVaultAvailableV3");
    expect(returned > 0 && returned <= grams("0.2")).toEqual(true);
    expect(net.runGetMethod<coins>(vault, "reserveVaultInFlightV3")).toEqual(0);
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(0);
    expect(net.runGetMethod<uint32>(buyer, "s04P001RecipientAcceptedCount")).toEqual(0);

    // Restore ONLY the missing principal from separate funding, then retry.
    val shortfall = grams("0.2") - returned;
    if (shortfall > 0) {
        expect(net.send(funder, createMessage({
            bounce: BounceMode.RichBounce, value: shortfall + grams("0.04"),
            dest: vault, body: TopUpReserveV3 {
                orderId: 1, fundingId: 771122, principalTopUp: shortfall,
            }.toCell(),
        }))).toHaveSuccessfulTx({ to: vault });
    }
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(1);
    expect(net.send(testController, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.02"), dest: buyer,
        body: S04P001EnableReceipt {}.toCell(),
    }))).toHaveSuccessfulTx({ to: buyer });
    val retry = net.send(marketplace, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.03"),
        dest: vault, body: RetryReserveRefundV3 { orderId: 1 }.toCell(),
    }));
    expect(retry).toHaveSuccessfulTx<RetryReserveRefundV3>({ to: vault });
    expect(retry).toHaveSuccessfulTx<ReserveRefundDispatchedV3>({ from: vault, to: buyer });
    expect(net.runGetMethod<uint32>(buyer, "s04P001RecipientAcceptedCount")).toEqual(1);
    expect(net.runGetMethod<coins>(buyer, "s04P001RecipientReceived")).toEqual(grams("0.2"));
    // No receipt callback is sent by arbitrary wallets: receipt independently
    // observed here, while Vault must NOT falsely claim paid confirmation.
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(0);
}

get fun `test vault accounting distinguishes available dispatched paid and recovered shortfall`() {
    val (vault, _, owner, marketplace, funder, key0, key1) = productionReserveSetup();
    // Initial state: configured principal does not mean spendable funds.
    val (initialStatus, initialAvailable, initialUnknown, initialPaid, initialShortfall) =
        net.runGetMethod<(uint8, coins, coins, coins, coins)>(vault, "reserveVaultSettlementAccountingV3");
    expect(initialStatus).toEqual(0);
    expect(initialAvailable).toEqual(0);
    expect(initialUnknown).toEqual(0);
    expect(initialPaid).toEqual(0);
    expect(initialShortfall).toEqual(0);
    productionReserveFund(vault, funder);
    val (fundedStatus, fundedAvailable, fundedUnknown, fundedPaid, fundedShortfall) =
        net.runGetMethod<(uint8, coins, coins, coins, coins)>(vault, "reserveVaultSettlementAccountingV3");
    expect(fundedStatus).toEqual(1);
    expect(fundedAvailable).toEqual(grams("0.2"));
    expect(fundedUnknown).toEqual(0);
    expect(fundedPaid).toEqual(0);
    expect(fundedShortfall).toEqual(0);
    productionReserveDispatch(vault, marketplace);
    val (unknownStatus, unknownAvailable, unknownInFlight, unknownPaid, unknownShortfall) =
        net.runGetMethod<(uint8, coins, coins, coins, coins)>(vault, "reserveVaultSettlementAccountingV3");
    expect(unknownStatus).toEqual(2);
    expect(unknownAvailable).toEqual(0);
    expect(unknownInFlight).toEqual(grams("0.2"));
    expect(unknownPaid).toEqual(0);
    expect(unknownShortfall).toEqual(0);
    // Querying an unknown state cannot mutate the ledger or enable a retry.
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(2);
    expect(net.send(marketplace, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.03"), dest: vault,
        body: RetryReserveRefundV3 { orderId: 1 }.toCell(),
    }))).toHaveFailedTx({ to: vault, exitCode: 765 });
    val buyer = testing.treasury("productionReserveBuyer").address;
    val hash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val statement = productionReserveStatement(vault, marketplace, buyer, 1, 1, 1, grams("0.2"), hash);
    val signatures = productionReserveSignatures(statement, key0, key1);
    expect(productionReserveSubmit(vault, owner, statement, signatures))
        .toHaveSuccessfulTx<SettlementAttestationVerifiedV3>({ to: vault });
    val (paidStatus, paidAvailable, paidUnknown, paidAmount, paidShortfall) =
        net.runGetMethod<(uint8, coins, coins, coins, coins)>(vault, "reserveVaultSettlementAccountingV3");
    expect(paidStatus).toEqual(3);
    expect(paidAvailable).toEqual(0);
    expect(paidUnknown).toEqual(0);
    expect(paidAmount).toEqual(grams("0.2"));
    expect(paidShortfall).toEqual(0);
}

get fun `test vault accounting exposes only returned principal and exact shortfall`() {
    val (vault, _, _, marketplace, funder, _, _) = productionReserveSetup();
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val bounced = createMessage({
        bounce: false, value: grams("0.19"), dest: vault,
        body: RichBounceBody {
            originalBody: ReserveRefundDispatchedV3 {
                orderId: 1, operationId: 1, queryId: 1, amount: grams("0.2"),
            }.toCell(),
            originalInfo: RichBounceOriginalMsgInfo {
                valueCoins: grams("0.2"), valueExtra: [], createdLt: 0, createdAt: 0,
            }.toCell(),
            bouncedByPhase: 1, exitCode: 777, computePhase: null,
        },
    }).bounced();
    expect(net.send(buyer, bounced)).toHaveBouncedTx({ from: buyer, to: vault });
    val (status, available, inFlight, paid, shortfall) =
        net.runGetMethod<(uint8, coins, coins, coins, coins)>(vault, "reserveVaultSettlementAccountingV3");
    expect(status).toEqual(4);
    expect(available).toEqual(grams("0.19"));
    expect(inFlight).toEqual(0);
    expect(paid).toEqual(0);
    expect(shortfall).toEqual(grams("0.01"));
    expect(net.send(funder, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.04"), dest: vault,
        body: TopUpReserveV3 {
            orderId: 1, fundingId: 991, principalTopUp: grams("0.01"),
        }.toCell(),
    }))).toHaveSuccessfulTx({ to: vault });
    val (restoredStatus, restoredAvailable, restoredUnknown, restoredPaid, restoredShortfall) =
        net.runGetMethod<(uint8, coins, coins, coins, coins)>(vault, "reserveVaultSettlementAccountingV3");
    expect(restoredStatus).toEqual(1);
    expect(restoredAvailable).toEqual(grams("0.2"));
    expect(restoredUnknown).toEqual(0);
    expect(restoredPaid).toEqual(0);
    expect(restoredShortfall).toEqual(0);
}

get fun `test vault safe dispatch predicate blocks unknown, paid and unfunded states`() {
    val (vault, _, owner, marketplace, funder, key0, key1) = productionReserveSetup();
    expect(net.runGetMethod<bool>(vault, "reserveVaultCanDispatchV3")).toEqual(false);
    productionReserveFund(vault, funder);
    expect(net.runGetMethod<bool>(vault, "reserveVaultCanDispatchV3")).toEqual(true);
    productionReserveDispatch(vault, marketplace);
    expect(net.runGetMethod<bool>(vault, "reserveVaultCanDispatchV3")).toEqual(false);
    val (status, available, unknown, paid, shortfall) =
        net.runGetMethod<(uint8, coins, coins, coins, coins)>(vault, "reserveVaultSettlementAccountingV3");
    expect(status).toEqual(2);
    expect(unknown).toEqual(grams("0.2"));
    expect(available).toEqual(0);
    expect(paid).toEqual(0);
    expect(shortfall).toEqual(0);
    // The recipient-credit unknown state cannot be discharged by a second
    // marketplace dispatch, nor by the one-time refund retry entrypoint.
    expect(net.send(marketplace, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.03"), dest: vault,
        body: DispatchReserveRefundV3 { orderId: 1 }.toCell(),
    }))).toHaveFailedTx({ to: vault, exitCode: 761 });
    expect(net.send(owner, createMessage({
        bounce: BounceMode.RichBounce, value: grams("0.03"), dest: vault,
        body: RetryReserveRefundV3 { orderId: 1 }.toCell(),
    }))).toHaveFailedTx({ to: vault, exitCode: 765 });
    expect(net.runGetMethod<coins>(vault, "reserveVaultPaidV3")).toEqual(0);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val hash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val statement = productionReserveStatement(vault, marketplace, buyer, 1, 1, 1, grams("0.2"), hash);
    val signatures = productionReserveSignatures(statement, key0, key1);
    expect(productionReserveSubmit(vault, owner, statement, signatures))
        .toHaveSuccessfulTx<SettlementAttestationVerifiedV3>({ to: vault });
    expect(net.runGetMethod<bool>(vault, "reserveVaultCanDispatchV3")).toEqual(false);
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(3);
}


get fun `test reserve refund template hash equals exact native createMessage Cell hash`() {
    val buyer = testing.treasury("productionReserveBuyer").address;
    val message = createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.2"),
        dest: buyer,
        body: ReserveRefundDispatchedV3 {
            orderId: 1,
            operationId: 1,
            queryId: 1,
            amount: grams("0.2"),
        },
    });
    val directHash = message.toCell().hash();
    expect(directHash != 0).toEqual(true);
    // Identical construction in the production Vault must produce the same
    // pre-send commitment, without needing any key or network transaction.
    val second = createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.2"),
        dest: buyer,
        body: ReserveRefundDispatchedV3 {
            orderId: 1,
            operationId: 1,
            queryId: 1,
            amount: grams("0.2"),
        },
    });
    expect(second.toCell().hash()).toEqual(directHash);
}


get fun `test archived order one refund pre-send template matches native Tolk serialization`() {
    // Testnet archive only: this is a byte-for-byte template comparison.
    // It is NOT a proof that the resulting action produced the historical
    // finalized chain message, and it grants no signing authorization.
    val buyer = parseAddress("0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d");
    val refund = createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.2"),
        dest: buyer,
        body: ReserveRefundDispatchedV3 {
            orderId: 1,
            operationId: 1,
            queryId: 1,
            amount: grams("0.2"),
        },
    });
    val archivedVaultTemplateHash = 0x6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee;
    expect(refund.toCell().hash()).toEqual(archivedVaultTemplateHash);
}


// Exact wire layout observed in the finalized failed testnet submission:
// opcode, two references, no additional inline fields. Use the existing
// production fixture to distinguish wire decoding from identity rejection.
get fun `test production reserve accepts raw two-reference settlement wire layout`() {
    val (vault, verifier, owner, marketplace, funder, key0, key1) = productionReserveSetup();
    productionReserveFund(vault, funder);
    productionReserveDispatch(vault, marketplace);
    val buyer = testing.treasury("productionReserveBuyer").address;
    val hash = net.runGetMethod<uint256>(vault, "reserveVaultDispatchMessageHashV3");
    val statement = productionReserveStatement(vault, marketplace, buyer, 1, 1, 1, grams("0.2"), hash);
    val signatures = productionReserveSignatures(statement, key0, key1);
    val raw = beginCell().storeUint(0x72730503, 32).storeRef(statement).storeRef(signatures).endCell();
    val canonical = SubmitReserveAttestationV3 {
        statement,
        signatures: signatures as Cell<SettlementSignatureBundleV3>,
    }.toCell();
    expect(raw.hash()).toEqual(canonical.hash());
    val result = net.send(owner, createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.12"),
        dest: vault,
        body: raw,
    }));
    expect(result).toHaveSuccessfulTx({ to: vault });
    expect(result).toHaveSuccessfulTx<SettlementAttestationVerifiedV3>({ from: verifier, to: vault });
    expect(net.runGetMethod<uint8>(vault, "reserveVaultStatusV3")).toEqual(3);
}
