// Pure settlement statement codec. No wallet, network or private-key imports.
import { Address, beginCell } from "@ton/core";

function uint256FromHex(value) {
  if (typeof value !== "string" || value.trim() !== value) throw new Error("Invalid uint256 hash");
  const normalized = value.replace(/^0x/i, "").toLowerCase();
  if (/^[0-9a-f]{64}$/.test(normalized)) return BigInt("0x" + normalized);
  // TON Center v2 returns transaction_id.hash in RFC 4648 Base64.
  // Accept only a canonical 32-byte digest, never an arbitrary decoded payload.
  if (/^[A-Za-z0-9+/]{43}=$/.test(value)) {
    const bytes = Buffer.from(value, "base64");
    if (bytes.length === 32 && bytes.toString("base64") === value) {
      return BigInt("0x" + bytes.toString("hex"));
    }
  }
  throw new Error("Invalid uint256 hash");
}

// On-chain getter values are unsigned bigints; RPC/message hashes are canonical
// 32-byte hex or Base64. Never parse a digit-only hex digest as decimal.
function uint256Hash(value) {
  if (typeof value === "bigint" && value >= 0n && value < (1n << 256n)) return value;
  return uint256FromHex(value);
}

export function buildV3SettlementStatement({
  marketplace, vault, buyer, orderId, principal, operationId, queryId,
  dispatchTransactionHash, dispatchMessageHash, receiptTransactionHash,
  schemaVersion = 1, dispatchTemplateHash,
  receiptMessageHash, masterchainSeqno, expiresAt, epoch, networkGlobalId = -3,
}) {
  if (networkGlobalId !== -3 && networkGlobalId !== -239) throw new Error("Unsupported network");
  if (schemaVersion !== 1 && schemaVersion !== 2) throw new Error("Unsupported schema");
  if (schemaVersion === 1 && dispatchTemplateHash !== undefined) throw new Error("Template hash requires schema 2");
  if (schemaVersion === 2 && (uint256Hash(dispatchTemplateHash) === 0n || uint256Hash(dispatchMessageHash) === 0n)) throw new Error("Missing dispatch commitment");
  const identity = beginCell()
    .storeAddress(Address.parse(marketplace))
    .storeAddress(Address.parse(vault))
    .storeAddress(Address.parse(buyer))
    .storeUint(BigInt(orderId), 64)
    .storeCoins(BigInt(principal))
    .endCell();
  const operation = beginCell()
    .storeUint(BigInt(operationId), 64)
    .storeUint(BigInt(queryId), 64)
    .endCell();
  const dispatchBuilder = beginCell()
    .storeUint(uint256FromHex(dispatchTransactionHash), 256)
    .storeUint(uint256Hash(dispatchMessageHash), 256);
  // Schema 2 commits to both distinct hashes; encoding alone does not prove their binding.
  if (schemaVersion === 2) dispatchBuilder.storeUint(uint256Hash(dispatchTemplateHash), 256);
  const dispatch = dispatchBuilder.endCell();
  const result = beginCell()
    .storeUint(1, 8)
    .storeUint(uint256FromHex(receiptTransactionHash), 256)
    .storeUint(uint256Hash(receiptMessageHash), 256)
    .storeCoins(BigInt(principal))
    .storeUint(BigInt(masterchainSeqno), 32)
    .storeUint(BigInt(expiresAt), 64)
    .storeUint(BigInt(epoch), 32)
    .endCell();
  return beginCell()
    .storeUint(0x56523301, 32)
    .storeUint(schemaVersion, 16)
    .storeInt(networkGlobalId, 32)
    .storeRef(identity)
    .storeRef(operation)
    .storeRef(dispatch)
    .storeRef(result)
    .endCell();
}

