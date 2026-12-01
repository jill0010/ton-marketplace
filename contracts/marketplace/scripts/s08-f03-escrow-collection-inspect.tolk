// F03-01: inspect the ACTUAL existing Escrow storage with the exact on-chain
// NFTEscrowV2Storage schema. Read-only: no wallet, message or transaction.
import "@acton/env"
import "@acton/fmt"
import "@acton/io"
import "@acton/emulation/network"
import "@contracts/types"

fun main() {
    assert ((env<int>("V3_F03_NETWORK_GLOBAL_ID") ?? 0) == -3) throw 975;
    val escrow = parseAddress("kQBg0r8DE-yw95FomzFnxyP43eZ8yw0Ju98hDzBK2Q6FWDXr");
    val expectedOwner = parseAddress("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu");
    val expectedMarket = parseAddress("kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM");
    val collection = parseAddress("0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc");

    // Acton network does not expose a generic get_contract_data getter.
    // The actual account data BOC must be fetched and decoded by an offline
    // storage parser; this source is intentionally compile-only and fail-closed.
    assert (false) throw 980;
    val raw = beginCell().endCell();
    val state = NFTEscrowV2Storage.fromCell(raw);
    assert (state.owner == expectedOwner && state.marketplace == expectedMarket) throw 976;
    val collections = state.callbacks.load().collectionStorage.load();
    val status = collections.collections.get(collection);
    val code = collections.collectionItemCodes.get(collection);
    println("F03_ESCROW_COLLECTION_STATUS_PRESENT: {}", status.isFound);
    if (status.isFound) { println("F03_ESCROW_COLLECTION_STATUS: {}", status.loadValue()); }
    println("F03_ESCROW_ITEM_CODE_PRESENT: {}", code.isFound);
    if (code.isFound) {
        val item = NFTEscrowV2CollectionItemCode.fromCell(code.loadValue());
        println("F03_ESCROW_ITEM_KIND: {}", item.kind);
        println("F03_ESCROW_ITEM_HASH: {}", item.code.hash());
    }
    println("F03_READ_ONLY_NO_TRANSACTION: true");
}
