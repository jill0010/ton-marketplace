// S08-05: ensure the on-chain TESTNET Vault runs the exact code exercised by
// the successful Contracts/ReserveVaultV3 emulation run c2ee57c.
// This guard is read-only and must run before any wallet lock or submission.
// The immutable, failed 2026-12-03 Vault was a DIFFERENT deployed build.
import {Cell} from "@ton/core";

export const TESTED_VAULT_CODE_HASH =
  "edf1c426c03e4941e7be7632ca0c0f9b2cebe8fbc8d2b11a533886b4babafc4f";
export const FAILED_LIVE_VAULT_CODE_HASH =
  "1f2851e1d85df82c10dc6a7f35f6c21196c8d40ff76e28ec376aa7db8d7c6c75";

export async function assertTestnetVaultCodeMatchesTestedBuild(
  address, {fetcher=fetch,expected=TESTED_VAULT_CODE_HASH}={}
) {
  if(typeof address!=="string"||!/^0:[a-f0-9]{64}$/.test(address))
    throw Error("Invalid pinned Vault address");
  if(typeof expected!=="string"||! /^[a-f0-9]{64}$/.test(expected))
    throw Error("Missing expected compiled Vault code hash");
  const url=new URL("https://testnet.toncenter.com/api/v2/getAddressInformation");
  url.searchParams.set("address",address);
  let response;
  try {
    response=await fetcher(url.toString(),{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(10000)
    });
  }catch{throw Error("Testnet Vault code lookup unavailable; no broadcast");}
  if(!response.ok)throw Error("Testnet Vault code lookup HTTP "+response.status+"; no broadcast");
  const data=await response.json();
  if(data.ok!==true||data.result?.state!=="active"||
     typeof data.result?.code!=="string"||data.result.code.length>131072)
    throw Error("Active testnet Vault executable code unavailable; no broadcast");
  let roots;
  try {
    const bytes=Buffer.from(data.result.code,"base64");
    if(bytes.toString("base64")!==data.result.code)throw Error("Invalid code BOC");
    roots=Cell.fromBoc(bytes);
  }catch{throw Error("Invalid testnet Vault code BOC; no broadcast");}
  if(roots.length!==1)throw Error("Unexpected deployed Vault code roots; no broadcast");
  const actual=roots[0].hash().toString("hex");
  if(actual!==expected)
    throw Error("VAULT_CODE_MISMATCH: live="+actual+" tested="+expected+"; no broadcast");
  return Object.freeze({address,codeHash:actual,networkGlobalId:-3});
}
