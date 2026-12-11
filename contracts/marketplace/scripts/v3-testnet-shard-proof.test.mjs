import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync,existsSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {runPinnedLiteClient} from "./v3-testnet-masterchain-proof.mjs";
import {parseLiteBlockId,assertShardAccountProof,runLiteAccountTranscript} from "./v3-testnet-shard-proof.mjs";

const account="0:"+"ab".repeat(32);
const mc="(-1,8000000000000000,98360221):"+"90".repeat(32)+":"+"ca".repeat(32);
const shard="(0,8000000000000000,103540951):"+"85".repeat(32)+":"+"a2".repeat(32);
const log=`got account state for ${account}\nwith respect to blocks ${mc} and ${shard}\naccount state is empty\n`;
const expected={account,masterchainBlock:mc,shardBlock:shard};
test("extracts exact verified shard descriptor and does not claim transaction finality",()=>{
 const r=assertShardAccountProof(log,expected);
 assert.equal(r.shardDescriptorChecked,true);
 assert.equal(r.masterchainBlock,mc.toUpperCase().replace("(-1,","(-1,")); // case-insensitive canonical identity
 assert.equal(r.shardBlock,shard.toUpperCase());
 assert.equal(r.transactionInclusionVerified,false);
 assert.equal(r.maySign,false);
});
test("rejects wrong shard, masterchain, ambiguous output, missing account and invalid proofs",()=>{
 for(const text of [
   log.replace("103540951","103540952"),
   log.replace("98360221","98360222"),
   log+log,
   log.replace("account state is empty","account read not performed"),
   log.replace(account,"0:"+"cd".repeat(32)),
   log.replace(`got account state for ${account}`,"got account state for 0:"+"cd".repeat(32)),
   log.replace(`got account state for ${account}`,"getaccount completed"),
   log+"\nfailed query: fake\n",
   log+"\nshard configuration mismatch\n",
   log.replace(shard,shard.replace("85","86")),
   log.replace("with respect to blocks","with respect to unknown blocks")
 ]) assert.throws(()=>assertShardAccountProof(text,expected));
});
test("rejects malformed and unexpected block identities",()=>{
 for(const raw of ["", "(-1,0,2):"+"0".repeat(64)+":"+"0".repeat(64),mc+"00",shard])
    assert.throws(()=>parseLiteBlockId(raw,-1));
 assert.throws(()=>parseLiteBlockId("(-1,8000000000000000,4294967296):"+"a".repeat(64)+":"+"b".repeat(64),-1));
 assert.throws(()=>assertShardAccountProof(log,{...expected,account:"mainnet"}));
});

test("non-FUSE runtime isolates both masterchain and shard transcript execution and preserves stderr",()=>{
 const dir=mkdtempSync(join(tmpdir(),"freegment-lite-test-"));
 const binary=join(dir,"fake-appimage");
 const old=process.env.CHANNEL_TESTNET_LITE_EXTRACT_AND_RUN;
 try{
  writeFileSync(binary,`#!/bin/sh
set -eu
test "$1" = "--appimage-extract"
mkdir squashfs-root
cat > squashfs-root/AppRun <<'APP'
#!/bin/sh
test "$TMPDIR" = "$PWD" || exit 97
test "$APPDIR" = "$PWD/squashfs-root" || exit 98
printf '%s\\n' "$PWD" >&2
printf 'transcript:%s\\n' "$1"
APP
chmod 700 squashfs-root/AppRun
`,{mode:0o700});
  process.env.CHANNEL_TESTNET_LITE_EXTRACT_AND_RUN="1";
  const opts={encoding:"utf8",timeout:5000,stdio:["ignore","pipe","pipe"]};
  let first;
  assert.equal(runPinnedLiteClient(binary,["masterchain"],opts,(exe,args,options)=>{
   first=options.cwd;
   assert.equal(exe,join(first,"squashfs-root","AppRun"));
   return "masterchain";
  }),"masterchain");
  assert.equal(existsSync(first),false);
  const transcript=runLiteAccountTranscript(binary,["account"],opts);
  const second=transcript.split("\n")[0];
  assert.match(second,/^\/tmp\/freegment-lite-/);
  assert.notEqual(first,second);
  assert.match(transcript,/transcript:account/);
  assert.equal(existsSync(second),false);
 }finally{
  if(old===undefined)delete process.env.CHANNEL_TESTNET_LITE_EXTRACT_AND_RUN;
  else process.env.CHANNEL_TESTNET_LITE_EXTRACT_AND_RUN=old;
  rmSync(dir,{recursive:true,force:true});
 }
});
