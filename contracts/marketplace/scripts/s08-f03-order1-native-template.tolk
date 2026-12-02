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
    println("F03_NATIVE_MESSAGE_RECONSTRUCTION_ONLY: true");
    println("F03_NATIVE_SETTLEMENT_RELEASE: NO_GO");
}
