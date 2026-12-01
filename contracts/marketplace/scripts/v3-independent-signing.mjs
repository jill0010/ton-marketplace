// Offline primitives only. No network, wallet, or production key provisioning.
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { beginCell, Dictionary } from "@ton/core";
const PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI = Buffer.from("302a300506032b6570032100", "hex");
function bytes(value, length) {
  if (typeof value !== "string" || !new RegExp("^[0-9a-f]{" + length * 2 + "}$").test(value)) throw new Error("Invalid canonical hex");
  return Buffer.from(value, "hex");
}
function indexOfSigner(index) {
  if (!Number.isInteger(index) || index < 0 || index > 2) throw new Error("Invalid signer index");
  return index;
}
// approvedHash must come from the operator's independent verification.
// This function does not itself establish finality or operator independence.
export function signApprovedStatement(statement, approvedHash, index, seedHex) {
  indexOfSigner(index);
  const digest = statement.hash();
  if (!digest.equals(bytes(approvedHash, 32))) throw new Error("Statement not independently approved");
  const key = createPrivateKey({ key: Buffer.concat([PKCS8, bytes(seedHex, 32)]), format: "der", type: "pkcs8" });
  const publicKey = createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
  return { index, statementHash: digest.toString("hex"), publicKey, signature: sign(null, digest, key).toString("hex") };
}
// Aggregator accepts only public keys and detached signatures. The trusted
// key list must be pinned to the intended verifier configuration externally.
export function aggregateQuorum(statement, trustedKeys, packets) {
  if (!Array.isArray(trustedKeys) || trustedKeys.length !== 3 || new Set(trustedKeys).size !== 3) throw new Error("Three distinct trusted keys required");
  trustedKeys.forEach(key => bytes(key, 32));
  if (!Array.isArray(packets) || packets.length !== 3) throw new Error("Exactly three signatures required");
  const digest = statement.hash();
  const seen = new Set();
  const signatures = Dictionary.empty(Dictionary.Keys.Uint(8), Dictionary.Values.Cell());
  for (const packet of packets) {
    const index = indexOfSigner(packet.index);
    if (seen.has(index) || packet.publicKey !== trustedKeys[index] || packet.statementHash !== digest.toString("hex")) throw new Error("Signer or statement mismatch");
    const key = createPublicKey({ key: Buffer.concat([SPKI, bytes(trustedKeys[index], 32)]), format: "der", type: "spki" });
    const signature = bytes(packet.signature, 64);
    if (!verify(null, digest, key, signature)) throw new Error("Invalid signature");
    seen.add(index);
    signatures.set(index, beginCell().storeBuffer(signature).endCell());
  }
  return beginCell().storeDict(signatures).endCell();
}
