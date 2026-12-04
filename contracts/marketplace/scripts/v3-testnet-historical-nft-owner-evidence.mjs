// F05-01: testnet-only independent historical NFT owner proof join.
// The authenticated Lite Client account transcript must already have passed
// trusted Masterchain->shard proof in the invoking workflow. TON Center's
// current getter result is used only as a decoder cross-check, NOT as proof.
import {readFileSync} from 'node:fs';
import {Address,Cell} from '@ton/core';

const NFT='0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764';
const BUYER='0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c';
const LIB='91d9e2ac169fc785ce00de0a81af27622b9b7d1764415c775e7e50c03ce98aa2';
const CODEHASH='30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251';
const MC='(-1,8000000000000000,98360221):908E908A0218998E8DDD01611983A72F83AB8992D365B38EA59166BD24206E6A:CA3B556E163355DCE7BD3B2C58631F6704BF3BCBC01798E77692C8487062AF5B';
const SHARD='(0,8000000000000000,103540951):8518903CE71FC1D29911485EC95B30F54FEB3BDB4CA6B85BE7FB69CAB76E7EB3:A2E82E6710997614C94BED5B62AC3ECDFE1D4799561C5D1C517340799110416E';

export function verifyHistoricalNftOwnerTranscript(log,payload){
 if(typeof log!=='string'||log.length>2e6||!log.includes('account state is (account')||
   !log.includes('state:(account_active')||
   !log.toLowerCase().includes(NFT.slice(2).toLowerCase())||
   !log.includes(MC)||!log.includes(SHARD))throw Error('Unanchored or inactive historical NFT state');
 const code=log.match(/code:\(just[\s\S]*?SPECIAL x\{02([0-9a-f]{64})\}/i);
 if(!code||code[1].toLowerCase()!==LIB)throw Error('Historical NFT code library reference mismatch');
 const codeCell=Cell.fromBoc(Buffer.from('b5ee9c7201010101002300084202'+LIB,'hex'));
 if(codeCell.length!==1||!codeCell[0].isExotic||
    codeCell[0].hash().toString('hex')!==CODEHASH)throw Error('Reference code hash mismatch');
 const match=log.match(/data:\(just([\s\S]*?)library:nothing/i);
 if(!match)throw Error('Historical active NFT data not found');
 const data=match[1];
 if(payload?.ok!==true||payload?.result?.exit_code!==0||!Array.isArray(payload.result.stack)||
    payload.result.stack.length!==5)throw Error('No independent successful NFT getter');
 const live=payload?.accountInfo;
 if(live?.ok!==true||live?.result?.state!=='active'||typeof live.result.code!=='string')
    throw Error('No independently returned active NFT account code');
 const latestCells=Cell.fromBoc(Buffer.from(live.result.code,'base64'));
 if(latestCells.length!==1||latestCells[0].hash().toString('hex')!==CODEHASH)
    throw Error('Current NFT bytecode differs from pinned historical library reference');
 const item=payload.result.stack[3];
 if(!Array.isArray(item)||item[0]!=='cell'||typeof item[1]?.bytes!=='string'||
    item[1]?.object?.data?.len!==267||typeof item[1]?.object?.data?.b64!=='string')
    throw Error('Unexpected NFT owner tuple cell');
 const cells=Cell.fromBoc(Buffer.from(item[1].bytes,'base64'));
 if(cells.length!==1||cells[0].isExotic||cells[0].bits.length!==267||cells[0].refs.length!==0)
    throw Error('Invalid NFT owner cell');
 const addr=cells[0].beginParse().loadAddress();
 if(!addr||addr.toRawString()!==BUYER)throw Error('Owner is not historical order buyer');
 // TON BOC stores a top-up bit after the 267 meaningful owner-address bits.
 // The official Lite Client prints the logical bits with zero padding; remove
 // ONLY the top-up nibble's low bit before comparing those exact 267 bits.
 const ownerPadded=Buffer.from(item[1].object.data.b64,'base64').toString('hex').slice(0,67);
 const ownerBits=ownerPadded.slice(0,-1)+(Number.parseInt(ownerPadded.at(-1),16)&0xe).toString(16);
 const ownerCells=[...data.matchAll(/x\{([0-9a-f]{67})\}/gi)];
 if(ownerCells.length!==1||ownerCells[0][1].toLowerCase()!==ownerBits)
    throw Error('Authenticated historical on-chain owner cell differs from independent getter');
 return {
   networkGlobalId:-3,scope:'exact NFT state at historical authenticated testnet MC and shard',
   nft:NFT,expectedBuyer:BUYER,decodedHistoricalOwner:addr.toRawString(),
   historicalMasterchain:MC,historicalShardBlock:SHARD,
   libraryReferenceHash:LIB,referenceCodeHash:CODEHASH,
   onChainHistoricalOwnerCell:ownerBits,
   getterCurrentStateCrossCheckOnly:true,currentCodeHashMatchesHistorical:true,
   historicalNftAccountProofRequired:true,
   historicalOwnerCellExactMatch:true,
   historicalBuyerOwnershipVerified:true,
   fullNftTransferMessageProven:false,globalNftDeliveryPolicyApproved:false,
   maySign:false,mainnetApproved:false
 };
}

if(process.argv[1]?.endsWith('/v3-testnet-historical-nft-owner-evidence.mjs')){
 const accountLog=readFileSync(process.env.HISTORICAL_NFT_ACCOUNT_LOG,'utf8');
 const provider=JSON.parse(readFileSync(process.env.NFT_GETTER_RPC_JSON,'utf8'));
 console.log(JSON.stringify(verifyHistoricalNftOwnerTranscript(accountLog,provider),null,2));
}
