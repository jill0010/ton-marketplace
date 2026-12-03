import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const install=readFileSync(new URL("./install-v3-testnet-single-vps.sh",import.meta.url),"utf8");

test("optional unsigned inbox is provisioned for the existing restricted settlement account",()=>{
 assert.match(install,/ton-v3-testnet-settlement-inbox\.service/);
 assert.match(install,/ConditionPathExists=\/etc\/ton-v3-testnet-settlement\/producer\.json/);
 assert.match(install,/ExecStart=\$node .*v3-testnet-settlement-task-inbox\.mjs --poll/);
 assert.match(install,/User=ton-v3-testnet-settlement/);
 assert.match(install,/Group=ton-v3-testnet-settlement/);
 assert.match(install,/ReadWritePaths=\/var\/lib\/ton-v3-testnet-settlement/);
 assert.match(install,/NoNewPrivileges=true/);
 assert.match(install,/ProtectSystem=strict/);
 assert.match(install,/\[\[ ! -e "\$producer_unit" \]\]/);
});

test("installer never starts, enables, signs or broadcasts an inbox service",()=>{
 assert.doesNotMatch(install,/systemctl\s+(?:start|enable|restart)\s+ton-v3-testnet-settlement-inbox/);
 assert.doesNotMatch(install,/ExecStart=.*(?:sendBoc|sendTransaction|broadcast|signApprovedStatement)/);
 assert.match(install,/No service started; signing and broadcasting remain disabled/);
});


test("single-VPS activation requires explicit local opt-in, validated seeds and never enables broadcasting",()=>{
 assert.match(install,/--enable-testnet-signing/);
 assert.match(install,/verify-v3-testnet-single-vps\\.mjs/);
 assert.match(install,/mode:"single-vps-testnet-signing"/);
 assert.doesNotMatch(install,/systemctl\\s+(?:start|enable|restart)\\s+ton-v3-testnet-signer/);
 assert.doesNotMatch(install,/ExecStart=.*(?:sendBoc|sendTransaction|broadcast)/);
});
