// Static regression guard for this candidate, not a deployed environment audit.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("candidate wallet is isolated, development-only and has no send/sign surface",()=>{
 const wallet=read("src/lib/offchain-isolated-wallet.ts"),panel=read("src/components/OffchainPurchaseIntent.tsx");
 assert.match(wallet,/new TonConnect\(/);assert.match(wallet,/setConnectionNetwork\(CHAIN.TESTNET\)/);assert.match(wallet,/new Map<string,string>/);
 assert.doesNotMatch(wallet,/\.(sendTransaction|signData|restoreConnection)\s*\(/);
 assert.doesNotMatch(wallet,/localStorage|sessionStorage/);
 assert.match(panel,/import\.meta\.env\.DEV/);assert.match(panel,/verify-offchain-test-wallet-proof|createIsolatedWalletConnection/);
});
test("candidate server actions remain default-off and never return transaction payloads",()=>{
 const entry=read("supabase/functions/v4-telegram-login/index.ts"),claim=read("supabase/functions/v4-telegram-login/payment-fixture-claim.ts"),proof=read("supabase/functions/v4-telegram-login/test-wallet-proof.ts"),account=read("supabase/functions/v4-telegram-login/test-wallet-account.ts");
 for(const flag of ["V4_OFFCHAIN_PAYMENT_FIXTURE_CLAIM_ENABLED","V4_OFFCHAIN_TEST_WALLET_PROOF_ENABLED","V4_OFFCHAIN_ATTEMPT_RECOVERY_PILOT_ENABLED"])assert.ok(entry.includes('Deno.env.get("'+flag+'")==="true"'));
 assert.match(claim,/payment_enabled:false,payment_confirmed:false,may_retry:false,may_broadcast:false/);
 assert.match(claim,/attempt_id:claim.data,state:"outcome_unknown",\.\.\.flags/);
 assert.match(proof,/payment_enabled:false,may_broadcast:false,fixture_only:true/);
 assert.match(account,/method:"GET",redirect:"error"/);
 for(const text of [claim,proof,account])assert.doesNotMatch(text,/sendTransaction\s*\(|sendBoc\s*\(|mark_paid\s*\(/);
});

test("R5 device session remains proof-only and invalidates stale connection",()=>{
 const session=read("src/lib/offchain-device-session.ts"),wallet=read("src/lib/offchain-isolated-wallet.ts"),panel=read("src/components/OffchainPurchaseIntent.tsx");
 assert.doesNotMatch(session,/\.(sendTransaction|signData|signMessage|restoreConnection)\s*\(/);
 assert.match(session,/r5ManifestUrl/);assert.match(session,/session_id/);assert.match(wallet,/storage.clear\(\)/);
 // R6 common scope replaces the old identity-ID-only continuity check.
 const lib=read("src/lib/telegram-login.ts"),scope=read("src/lib/anonymous-operation-scope.ts");
 assert.match(panel,/const a=r6SessionBinding\(before,identity\),b=r6SessionBinding\(after,identity\)/);
 assert.match(panel,/sameR6SessionBinding\(before,identity,after,current\)/);
 assert.match(panel,/callObservedTelegram\(\{action:"issue-offchain-test-wallet-proof"\},session.identity,/);
 assert.match(panel,/callObservedTelegram\(body,session.identity,/);
 assert.doesNotMatch(panel,/\b(?:r5SessionBinding|callBound)\s*\(/);
 assert.match(lib,/return telegramPageKey\(session,identity,Date.now\(\)\)/);
 assert.match(lib,/expected_telegram_id:identity.telegram_id,expected_verified_at:identity.verified_at/);
 assert.match(lib,/observedTelegramAuthority.run\(identity,readAnonymousScopeSession,live,Date.now,/);
 assert.match(scope,/JSON.stringify\(\[native.key,native.aal,i.telegram_id,i.verified_at\]\)/);
 assert.match(panel,/SIGNED_OUT/);assert.match(panel,/walletGeneration/);
});
