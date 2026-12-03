import test from "node:test";
import assert from "node:assert/strict";
import {parseTestnetLastMasterchainHead,readAuthenticatedTestnetHead}
  from "./v3-testnet-current-head-anchor.mjs";

const head="(-1,8000000000000000,58834999):"+"ab".repeat(32).toUpperCase()+":"+"cd".repeat(32).toUpperCase();
const transcript="server response\nlatest masterchain block known to server is "+head+"\n";

test("strictly parse an observed TESTNET Masterchain head without granting authority",()=>{
  const result=parseTestnetLastMasterchainHead(transcript,{minSeqno:58834998});
  assert.equal(result.networkGlobalId,-3);
  assert.equal(result.seqno,58834999);
  assert.equal(result.rootHash,"ab".repeat(32));
  assert.equal(result.fileHash,"cd".repeat(32));
  assert.equal(result.masterchainBlock,head);
  assert.equal(result.maySign,false);
  assert.equal(result.mayBroadcast,false);
});

test("rejects missing, conflicting, malformed, too-old and failed Lite Client head",()=>{
  const bad=[
    "latest masterchain block known to server is (0,8000000000000000,58834999):"+"aa".repeat(32)+":"+"bb".repeat(32),
    "latest masterchain block known to server is (-1,8000000000000000,0):"+"aa".repeat(32)+":"+"bb".repeat(32),
    "latest masterchain block known to server is "+head+"\nlatest masterchain block known to server is "+head.replace("ABAB","CDCD"),
    "failed query: latest masterchain block known to server is "+head,
    "latest masterchain block known to server is "+head+"f",
    "hello world",
  ];
  for(const line of bad)assert.throws(()=>parseTestnetLastMasterchainHead(line));
  assert.throws(()=>parseTestnetLastMasterchainHead(transcript,{minSeqno:58835000}));
  assert.throws(()=>parseTestnetLastMasterchainHead(transcript,{minSeqno:0}));
  assert.throws(()=>parseTestnetLastMasterchainHead("x".repeat(262145)));
});

test("live head observation refuses unpinned binaries, cannot accept relay flags",()=>{
  assert.throws(()=>readAuthenticatedTestnetHead({
    binary:"/not/pinned/lite-client",config:"/not/pinned/testnet.config",
    readLast:()=>transcript,verifyAnchor:()=>({
      networkGlobalId:-3,masterchainProofVerified:true,masterchainBlock:head
    })
  }),/ENOENT|Untrusted/);
  assert.throws(()=>readAuthenticatedTestnetHead({
    binary:"lite-client",config:"config.json",
    readLast:()=>transcript
  }),/Pinned Linux/);
});

test("real startup and last stdout may contain advancing or identical heads",()=>{
 const a="latest masterchain block known to server is "+head;
 const b=a.replace("58834999","58835000");
 assert.equal(parseTestnetLastMasterchainHead(a+"\n"+b).seqno,58835000);
 assert.equal(parseTestnetLastMasterchainHead(a+"\n"+a).seqno,58834999);
 assert.throws(()=>parseTestnetLastMasterchainHead(b+"\n"+a),/regressing/);
});
