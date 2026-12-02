// S08-F03 read-only reconstruction of the exact pre-send refund template.
// Runs inside the pinned Acton/Tolk toolchain. No network, wallet or send().
import "@acton/env"
import "@acton/io"
import "@contracts/ReserveVaultV3"

fun main() {
    val buyer = env<address>("F03_TESTNET_BUYER_ADDRESS");
    assert (buyer != null) throw 769;
    val refund = ReserveRefundDispatchedV3 {
        orderId: 1,
        operationId: 1,
        queryId: 1,
        amount: grams("0.2"),
    };
    val message = createMessage({
        bounce: BounceMode.RichBounce,
        value: grams("0.2"),
        dest: buyer!,
        body: refund,
    });
    println("F03_NATIVE_TEMPLATE_HASH_DECIMAL: {}", message.toCell().hash());
    println("F03_NATIVE_REFUND_BODY_HASH_DECIMAL: {}", refund.toCell().hash());
    // A single action list is a cons cell: out_list$_ {n:#} prev:^(OutList n)
    // action:OutAction. Reconstruct it only from the native message Cell,
    // preserving its exact Tolk serialization. SEND_MODE_PAY_FEES_SEPARATELY=1.
    val sendAction = beginCell()
        .storeUint(0x0ec3c86d, 32)
        .storeUint(1, 8)
        .storeRef(message.toCell())
        .endCell();
    val actions = beginCell()
        .storeRef(beginCell().endCell())
        .storeSlice(sendAction.beginParse())
        .endCell();
    println("F03_NATIVE_SINGLE_SEND_ACTION_LIST_HASH_DECIMAL: {}", actions.hash());
    println("F03_EXPECTED_CHAIN_ACTION_HASH_DECIMAL: {}", 0x793903de7581f3bd1a71c9920714ca89143d5948626ec4a5ead1374fa264b683);
    println("F03_SINGLE_SEND_ACTION_MATCHES_ARCHIVE: {}", actions.hash() == 0x793903de7581f3bd1a71c9920714ca89143d5948626ec4a5ead1374fa264b683);
    // Isolate the exact possible pre-send SENDRAWMSG modes. No candidate
    // matches unless its TL-B action-list Cell hash equals the historical
    // authenticated ActionPhase commitment. This is NOT a broadcast.
    val emptyActions = beginCell().endCell();
    var matchedMode: int = -1;
    var mode: int = 0;
    while (mode < 256) {
        val candidate = beginCell()
            .storeRef(emptyActions)
            .storeUint(0x0ec3c86d, 32)
            .storeUint(mode, 8)
            .storeRef(message.toCell())
            .endCell();
        if (candidate.hash() == 0x793903de7581f3bd1a71c9920714ca89143d5948626ec4a5ead1374fa264b683) {
            matchedMode = mode;
        }
        mode += 1;
    }
    println("F03_NATIVE_SINGLE_SEND_MATCHED_MODE: {}", matchedMode);
    println("F03_NATIVE_MESSAGE_RECONSTRUCTION_ONLY: true");
    println("F03_NATIVE_SETTLEMENT_RELEASE: NO_GO");
}
