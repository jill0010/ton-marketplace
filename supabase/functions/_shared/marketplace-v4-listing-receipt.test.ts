import { Address, Cell, toNano } from "@ton/core";
import { buildSingleApprovalV4TransferPayload, MARKETPLACE_V4_NFT_TRANSFER_MESSAGE_VALUE } from "../../../src/lib/marketplaceV2.ts";
import { matchV4ListingReceipt,parseV4ItemIndex } from "./marketplace-v4-listing-receipt.ts";
function check(value:unknown,message="Assertion failed"){if(!value)throw Error(message);}
const seller="0:"+"11".repeat(32),escrow="0:"+"22".repeat(32),collection="0:"+"33".repeat(32),nftItem="0:"+"44".repeat(32);
const itemIndex=(1n<<256n)-1n;
Deno.test("V4 TEP-62 one-transfer ABI preserves all three kinds and uint256",()=>{
 for(const kind of [1,2,3] as const){
  const body=Cell.fromBase64(buildSingleApprovalV4TransferPayload({queryId:999n,escrowAddress:escrow,sellerAddress:seller,collection,itemIndex,kind,priceTon:"1.234567891"})).beginParse();
  check(body.loadUint(32)===0x5fcc3d14);check(body.loadUintBig(64)===999n);
  check(body.loadAddress().equals(Address.parse(escrow)));check(body.loadAddress().equals(Address.parse(seller)));
  check(!body.loadBit());check(body.loadCoins()===toNano("0.25"));check(body.loadBit());
  const data=body.loadRef().beginParse();body.endParse();
  check(data.loadUint(32)===0x71b00400);check(data.loadAddress().equals(Address.parse(collection)));
  check(data.loadUintBig(256)===itemIndex);check(data.loadUint(8)===kind);
  check(data.loadCoins()===1234567891n);data.endParse();
 }
 check(MARKETPLACE_V4_NFT_TRANSFER_MESSAGE_VALUE===400000000n);
});
Deno.test("V4 receipt requires exact allocated IDs, seller, asset, price and both active states",()=>{
 for(const kind of [1,2,3] as const){
 const identity={seller,nftItem,collection,itemIndex,kind};
 const expected={...identity,productId:7n,escrowId:9n,price:1234567891n};
 const product={...identity,id:7n,escrowId:9n,queryId:11n,price:expected.price,status:2};
 const record={...identity,escrowId:9n,productId:7n,queryId:11n,status:1};
 check(matchV4ListingReceipt(expected,product,record));
 for(const mutation of [{price:1n},{status:1},{status:3},{escrowId:8n},{id:8n},{seller:nftItem},{itemIndex:1n},{kind:kind===1?2:1},{queryId:12n}]){
  check(!matchV4ListingReceipt(expected,{...product,...mutation},record),"Incorrect product accepted");
 }
 for(const mutation of [{status:7},{status:5},{status:9},{queryId:12n},{productId:8n},{collection:seller},{itemIndex:1n},{kind:kind===1?2:1}]){
  check(!matchV4ListingReceipt(expected,product,{...record,...mutation}),"Incorrect escrow accepted");
 }
 }
});
Deno.test("V4 payload refuses invalid price, overflow and zero/high-bit query",()=>{
 const valid={queryId:1n,escrowAddress:escrow,sellerAddress:seller,collection,itemIndex,kind:3 as const,priceTon:"1"};
 for(const change of [{priceTon:"0"},{priceTon:"0.0000000001"},{priceTon:"-1"},{itemIndex:1n<<256n},{queryId:0n},{queryId:1n<<63n},{escrowAddress:seller}]){
  let rejected=false;try{buildSingleApprovalV4TransferPayload({...valid,...change});}catch{rejected=true;}
  check(rejected,"Invalid payload accepted");
 }
});

import { getV4MainnetBinding, v4MainnetReleaseReady } from "./marketplace-v4-release.ts";
Deno.test("V4 mainnet remains closed even with all flags enabled until reviewed binding is committed",()=>{check(getV4MainnetBinding()===null);check(!v4MainnetReleaseReady(()=>"true"));});

Deno.test("V4 receipt and recovery parser require exact canonical uint256, not numeric aliases",()=>{
 for(const x of ["0","9007199254740993","18446744073709551616",itemIndex.toString()])check(parseV4ItemIndex(x)===BigInt(x));
 for(const x of ["", "00","01","+1","-1","0x1","1e3","1.5"," 1","1 ",(1n<<256n).toString(),"9".repeat(79),1,1n,null,undefined])check(parseV4ItemIndex(x)===null);
 for(const index of [-1n,1n<<256n]){
  const identity={seller,nftItem,collection,itemIndex:index,kind:1};
  const expected={...identity,productId:7n,escrowId:9n,price:1n};
  check(!matchV4ListingReceipt(expected,{...identity,id:7n,escrowId:9n,queryId:11n,price:1n,status:2},{...identity,escrowId:9n,productId:7n,queryId:11n,status:1}));
 }
});
