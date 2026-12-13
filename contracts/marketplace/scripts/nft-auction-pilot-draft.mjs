// Offline private policy draft. Public addresses and public keys only.
// No generated approvals, mnemonics, funds, remote calls or sends.
import {Cell,Address} from "@ton/core";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {privateFile} from "./nft-auction-executor.mjs";
import {deriveAuctionPilot} from "./nft-auction-pilot.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
export function draftAuctionPolicy(input,auctionCode,nftCode,reviewed){
 const hash=c=>c.hash().toString("hex");
 check(/^[a-f0-9]{64}$/.test(reviewed?.auction??"")&&/^[a-f0-9]{64}$/.test(reviewed?.nft??"")&&hash(auctionCode)===reviewed.auction&&hash(nftCode)===reviewed.nft,"Build hash mismatch");
 const roles=Object.fromEntries(["seller","manager","treasury","sponsor","buyerA","buyerB"].map(k=>[k,Address.parse(input[k]).toRawString()]));
 const p={...roles,...(input.walletMode===undefined?{}:{walletMode:input.walletMode}),networkGlobalId:-3,fixtureOnly:true,kind:"test_fixture",approvalVersion:1,executionApproved:false,approvalExpiresAt:0,auctionId:input.auctionId,validators:input.validators,codeHash:reviewed.auction,nftCodeHash:reviewed.nft,mockNftCodeHash:reviewed.nft,openingNano:"500000000",buyNowNano:"1000000000",minStepNano:"10000000",reserveNano:"200000000",maxPrincipalNano:"1000000000",costsNano:"0",feeBps:0,stepBps:500,duration:604800,extension:3600};
 const c=deriveAuctionPilot(p,auctionCode,nftCode);
 return {...p,nft:c.nft,auction:c.auction};
}
function code(file){const cells=Cell.fromBoc(privateFile(file,1048576));check(cells.length===1&&!cells[0].isExotic,"Single ordinary code root required");return cells[0]}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [input,auction,nft,auctionHash,nftHash,...rest]=process.argv.slice(2);
 check(rest.length===0,"Expected public inputs, two BOCs and reviewed hashes");
 const p=draftAuctionPolicy(JSON.parse(privateFile(input,32768).toString("utf8")),code(auction),code(nft),{auction:auctionHash,nft:nftHash});
 console.log(JSON.stringify(p,null,2));
}
