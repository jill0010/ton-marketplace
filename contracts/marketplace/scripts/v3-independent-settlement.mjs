// Offline settlement preparation; never broadcasts or reads wallet secrets.
import { Cell, beginCell } from "@ton/core";
import { buildV3SettlementStatement } from "./v3-settlement-statement.mjs";
import { aggregateQuorum } from "./v3-independent-signing.mjs";

export function prepareIndependentSettlement(fields) {
  const statement = buildV3SettlementStatement(fields);
  return { statementBoc: statement.toBoc().toString("base64"), statementHash: statement.hash().toString("hex") };
}
export function assembleIndependentSettlement(prepared, trustedKeys, packets, now = Math.floor(Date.now() / 1000), expectedNetworkGlobalId = -3) {
  const cells = Cell.fromBoc(Buffer.from(prepared.statementBoc, "base64"));
  if (cells.length !== 1) throw new Error("Expected one statement");
  const statement = cells[0];
  if (statement.hash().toString("hex") !== prepared.statementHash) throw new Error("Statement hash mismatch");
  const root = statement.beginParse();
  if (expectedNetworkGlobalId !== -3 && expectedNetworkGlobalId !== -239) throw new Error("Unsupported network");
  if (root.loadUint(32) !== 0x56523301 || root.loadUint(16) !== 1 || root.loadInt(32) !== expectedNetworkGlobalId) throw new Error("Settlement network mismatch");
  root.loadRef(); root.loadRef(); root.loadRef();
  const result = root.loadRef().beginParse();
  root.endParse();
  if (result.loadUint(8) !== 1) throw new Error("Expected successful refund");
  result.loadUintBig(256); result.loadUintBig(256); result.loadCoins(); result.loadUint(32);
  const expiry = result.loadUintBig(64);
  result.loadUint(32); result.endParse();
  if (!Number.isSafeInteger(now) || expiry < BigInt(now) || expiry > BigInt(now) + 900n) throw new Error("Statement expired or outside validity window");
  const bundle = aggregateQuorum(statement, trustedKeys, packets);
  return beginCell().storeUint(0x72730503, 32).storeRef(statement).storeRef(bundle).endCell();
}
