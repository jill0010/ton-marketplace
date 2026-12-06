// S09 replacement Mainnet post-deployment verification; read-only, never signs or broadcasts.
// Identity and compiled code hashes match the pinned four-contract December 6 relisting deployment.
import assert from "node:assert/strict";
import { Address, Cell } from "@ton/core";
import { decodeV3IntegerGetter } from "./verify-v3-production-testnet-bindings.mjs";
import { decodeAddressGetter } from "./verify-v3-testnet-bindings.mjs";

const candidate = {
 marketplace: ["EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg","5845185772261620662516326401464954229747514158223183316554916415369443491444"],
 escrow: ["EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC","105601242692031745976852338211109620588103537574173828076619767140303197666499"],
 verifier: ["EQDIO-y0M_WIC8khSjazG_6-F3nl8frIdSyduzcZtXk6R3Eh","48554242493581306809943871609685410612388248846918929602271324865431812983630"],
 coordinator: ["EQAbPtigEL6T_VyRjCObc68QxIQVbiSifLczGDCLrN7GH3ze","44220659510891585772478722253445660487247566930339294759940906561629100657154"],
};
const raw = value => Address.parse(value).toRawString();
const owner = raw("UQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVAx1-");
const treasury = raw("UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC");
const addresses = {};
const apiKey = process.env.TONCENTER_MAINNET_API_KEY;
assert(apiKey, "Missing Mainnet TONCenter API key");
const keys = [0,1,2].map(i => {
 const key = process.env["V3_VALIDATOR_"+i+"_PUBLIC_KEY"];
 assert(/^[0-9]+$/.test(key ?? ""), "Missing decimal validator public key");
 const n = BigInt(key); assert(n > 0n && n < (1n << 256n)); return n;
});
assert.equal(new Set(keys.map(String)).size,3);
for (const [role,[expected]] of Object.entries(candidate)) {
 const value = process.env["V3_MAINNET_"+role.toUpperCase()+"_ADDRESS"];
 assert(value, "Missing deployed "+role+" address");
 assert(!Address.parseFriendly(value).isTestOnly, "Test-only address prohibited");
 addresses[role] = raw(value);
 assert.equal(addresses[role],raw(expected),role+" candidate address mismatch");
}
async function rpc(method, params) {
 const url = new URL("https://toncenter.com/api/v2/"+method);
 const response = await fetch(url,{method:"POST",redirect:"error",headers:{"Content-Type":"application/json","X-API-Key":apiKey},body:JSON.stringify(params),signal:AbortSignal.timeout(20000)});
 assert(response.ok,method+" HTTP "+response.status);
 const body = await response.json(); assert(body.ok===true && body.result,method+" RPC failure"); return body.result;
}
async function getter(role,method,stack=[]) {
 const result=await rpc("runGetMethod",{address:addresses[role],method,stack});
 assert.equal(result.exit_code,0,method+" getter failed"); return result.stack;
}
for (const [role,[,hash]] of Object.entries(candidate)) {
 const info=await rpc("getAddressInformation",{address:addresses[role]});
 assert.equal(info.state,"active",role+" inactive");
 assert.equal(BigInt("0x"+Cell.fromBase64(info.code).hash().toString("hex")).toString(),hash,role+" code mismatch");
}
for (const [role,method,expected] of [
 ["marketplace","ownerV2",owner],["marketplace","escrowV2",addresses.escrow],
 ["marketplace","treasuryV2",treasury],["marketplace","marketplaceReserveCoordinatorV3",addresses.coordinator],
 ["escrow","owner",owner],["escrow","marketplace",addresses.marketplace],
 ["coordinator","reserveCoordinatorOwnerV3",owner],["coordinator","reserveCoordinatorMarketplaceV3",addresses.marketplace],
 ["coordinator","reserveCoordinatorVerifierV3",addresses.verifier],["verifier","verifierMarketplace",addresses.marketplace],
]) assert.equal(decodeAddressGetter(await getter(role,method)),expected,method);
for (const [role,method,expected] of [
 ["marketplace","purchaseSchemaVersionV3",3n],["marketplace","escrowConfiguredV2",-1n],
 ["marketplace","treasuryConfiguredV2",-1n],["marketplace","marketplaceReserveCoordinatorConfiguredV3",-1n],
 ["verifier","verifierNetwork",-239n],["verifier","verifierEpoch",1n],["verifier","verifierThreshold",3n],
 ["coordinator","reserveCoordinatorVaultCodeHashV3",107625309043853252011306698445185137821770107715334319494179553030855435418703n],
]) assert.equal(decodeV3IntegerGetter(await getter(role,method)),expected,method);
for (let i=0;i<3;i++) assert.equal(decodeV3IntegerGetter(await getter("verifier","verifierValidatorKey",[["num","0x"+i.toString(16)]])),keys[i],"validator "+i);
console.log(JSON.stringify({network:"mainnet",addresses,codeHashesVerified:true,bindingsVerified:true,noTransactionSent:true,checkoutApproved:false,settlementVerified:false},null,2));
