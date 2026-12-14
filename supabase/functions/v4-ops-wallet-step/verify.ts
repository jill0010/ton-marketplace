import { Buffer } from "node:buffer";
import { sha256 } from "npm:@ton/crypto";

import type { Slice, StateInit } from "npm:@ton/core";

import {
  Address,
  Cell,
  contractAddress,
  loadStateInit,
  WalletContractV1R1,
  WalletContractV1R2,
  WalletContractV1R3,
  WalletContractV2R1,
  WalletContractV2R2,
  WalletContractV3R1,
  WalletContractV3R2,
  WalletContractV4 as WalletContractV4R2,
  WalletContractV5R1,
} from "npm:@ton/ton";

const MAX_STATE_INIT_LENGTH=100000;
// =====================================================
// 2. 标准钱包版本及公钥解析
// =====================================================

function loadV1(cs: Slice): Buffer {
  cs.loadUint(32);
  return cs.loadBuffer(32);
}

function loadV2(cs: Slice): Buffer {
  cs.loadUint(32);
  return cs.loadBuffer(32);
}

function loadV3(cs: Slice): Buffer {
  cs.loadUint(32);
  cs.loadUint(32);
  return cs.loadBuffer(32);
}

function loadV4(cs: Slice): Buffer {
  cs.loadUint(32);
  cs.loadUint(32);
  return cs.loadBuffer(32);
}

function loadV5(cs: Slice): Buffer {
  cs.loadBoolean();
  cs.loadUint(32);
  cs.loadUint(32);
  return cs.loadBuffer(32);
}

const knownWallets = [
  {
    version: "V1R1",
    contract: WalletContractV1R1,
    load: loadV1,
  },
  {
    version: "V1R2",
    contract: WalletContractV1R2,
    load: loadV1,
  },
  {
    version: "V1R3",
    contract: WalletContractV1R3,
    load: loadV1,
  },
  {
    version: "V2R1",
    contract: WalletContractV2R1,
    load: loadV2,
  },
  {
    version: "V2R2",
    contract: WalletContractV2R2,
    load: loadV2,
  },
  {
    version: "V3R1",
    contract: WalletContractV3R1,
    load: loadV3,
  },
  {
    version: "V3R2",
    contract: WalletContractV3R2,
    load: loadV3,
  },
  {
    version: "V4R2",
    contract: WalletContractV4R2,
    load: loadV4,
  },
  {
    version: "V5R1",
    contract: WalletContractV5R1,
    load: loadV5,
  },
].map(({ version, contract, load }) => ({
  version,
  code: contract.create({
    workchain: 0,
    publicKey: Buffer.alloc(32),
  }).init.code,
  load,
}));

function tryExtractPublicKey(
  stateInit: StateInit,
): {
  publicKey: Buffer;
  version: string;
} | null {
  if (!stateInit.code || !stateInit.data) {
    return null;
  }

  for (const wallet of knownWallets) {
    try {
      if (!wallet.code.equals(stateInit.code)) {
        continue;
      }

      const publicKey = wallet.load(
        stateInit.data.beginParse(),
      );

      if (publicKey.length !== 32) {
        return null;
      }

      return {
        publicKey,
        version: wallet.version,
      };
    } catch {
      // 当前版本不匹配，继续检查其他版本
    }
  }

  return null;
}


import {signVerify} from "npm:@ton/crypto";
// TON Connect signData text digest; not a transaction signature.
// https://docs.ton.org/applications/ton-connect/how-to/sign-data
export async function verifyAdminSignData(result:unknown, stateInitBase64:unknown, expected:{wallet:string;domain:string;text:string;issuedAt:number}, now=Math.floor(Date.now()/1000)):Promise<boolean>{
 try{
  if(!result||typeof result!=="object"||typeof stateInitBase64!=="string"||stateInitBase64.length>MAX_STATE_INIT_LENGTH)return false;
  const r=result as Record<string,unknown>,p=r.payload as Record<string,unknown>|null;
  if(r.address!==expected.wallet||r.domain!==expected.domain||typeof r.timestamp!=="number"||!Number.isSafeInteger(r.timestamp)||r.timestamp<expected.issuedAt-5||r.timestamp>now+5||now-r.timestamp>180||!p||p.type!=="text"||p.text!==expected.text||typeof r.signature!=="string"||r.signature.length>128)return false;
  const address=Address.parse(expected.wallet);
  if(address.workChain!==0||address.toRawString()!==expected.wallet)return false;
  const init=loadStateInit(Cell.fromBase64(stateInitBase64).beginParse());
  if(!contractAddress(address.workChain,init).equals(address))return false;
  const key=tryExtractPublicKey(init);
  if(!key)return false;
  const signature=Buffer.from(r.signature,"base64");
  if(signature.length!==64||signature.toString("base64")!==r.signature)return false;
  const wc=Buffer.alloc(4),domain=Buffer.from(expected.domain,"utf8"),dl=Buffer.alloc(4),ts=Buffer.alloc(8),data=Buffer.from(expected.text,"utf8"),len=Buffer.alloc(4);
  wc.writeInt32BE(address.workChain);dl.writeUInt32BE(domain.length);ts.writeBigUInt64BE(BigInt(r.timestamp));len.writeUInt32BE(data.length);
  const digest=Buffer.from(await sha256(Buffer.concat([Buffer.from([255,255]),Buffer.from("ton-connect/sign-data/"),wc,address.hash,dl,domain,ts,Buffer.from("txt"),len,data])));
  return signVerify(digest,signature,key.publicKey);
 }catch{return false}
}

