import { Address, Cell, Dictionary, beginCell, contractAddress } from "npm:@ton/core@0.63.1";
import { Buffer } from "node:buffer";
const V3_MAINNET_MARKETPLACE=Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg");
const V3_MAINNET_ESCROW=Address.parse("EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC");
const EXPECTED_ESCROW_CODE = 105601242692031745976852338211109620588103537574173828076619767140303197666499n;
const COLLECTION_CODES: Record<string, { kind:number; hashes:string[]; collection?:string }> = {
  username: {kind:1, hashes:["a7a2616a4d639a076c2f67e7cce0423fd2a1c2ee550ad651c1eda16ee13bcaca"], collection:"0:80d78a35f955a14b679faa887ff4cd5bfc0f43b4a4eea2a7e6927f3701b273c2"},
  phone_number: {kind:2, hashes:["5b092991650fbc48b3288b08acc7677b22e4c25d48458c56d2a17f23e806b6b4"], collection:"0:0e41dc1dc3c9067ed24248580e12b3359818d83dee0304fabcf80845eafafdb2"},
  gift: {kind:3, hashes:["8b711e6809672c0335dc61d1da1dcc4059c973248af707bd586245085ea70b32","30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251"]}
};
// Exact StateInit reconstruction is independent of the indexer's numeric
// serialization. A truncated uint256 index cannot derive the real NFT address.
export function exactItemIndex(value: unknown): string | null {
  if(typeof value==="number") {
    if(!Number.isSafeInteger(value)||value<0)return null;
    value=String(value);
  }
  if(typeof value!=="string"||!/^\d{1,78}$/.test(value))return null;
  const n=BigInt(value);
  return n<(1n<<256n)?n.toString():null;
}
export function matchesItemStateInit(code:Cell, collection:Address, itemAddress:string, index:unknown):boolean {
  try {
    const exact=exactItemIndex(index);
    if(exact===null)return false;
    const cfg=beginCell().storeUint(BigInt(exact),256).storeAddress(collection).endCell();
    const data=beginCell().storeRef(cfg).storeBit(false).endCell();
    return contractAddress(0,{code,data}).equals(Address.parse(itemAddress));
  }catch{return false;}
}
export async function readCollectionPolicy():Promise<((collectionValue:unknown, kindValue:unknown, itemHash?:string, itemAddress?:string, itemIndex?:unknown)=>boolean)|null> {
  try {
    const apiKey=Deno.env.get("TONCENTER_MAINNET_API_KEY")??Deno.env.get("TONCENTER_API_KEY");
    if(!apiKey)return null;
    const url=new URL("https://toncenter.com/api/v2/getAddressInformation");
    url.searchParams.set("address",V3_MAINNET_ESCROW.toRawString());
    const response=await fetch(url,{headers:{"X-API-Key":apiKey},redirect:"error",signal:AbortSignal.timeout(12000)});
    if(!response.ok)return null;
    const {ok,result}=await response.json();
    if(ok!==true||result?.state!=="active"||typeof result.code!=="string"||typeof result.data!=="string")return null;
    const code=Cell.fromBoc(Buffer.from(result.code,"base64")), data=Cell.fromBoc(Buffer.from(result.data,"base64"));
    if(code.length!==1||data.length!==1||BigInt("0x"+code[0].hash().toString("hex"))!==EXPECTED_ESCROW_CODE)return null;
    const root=data[0].beginParse();
    if(!root.loadAddress().equals(Address.parse("EQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVA0C7"))||!root.loadAddress().equals(V3_MAINNET_MARKETPLACE))return null;
    root.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
    root.loadDict(Dictionary.Keys.Address(),Dictionary.Values.BigUint(64));
    root.loadUintBig(64);
    root.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.BigUint(64));
    const cb=root.loadRef().beginParse();
    if(root.remainingBits||root.remainingRefs)return null;
    cb.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
    cb.loadRef();cb.loadRef();
    const col=cb.loadRef().beginParse();
    if(cb.remainingBits||cb.remainingRefs)return null;
    const statuses=col.loadDict(Dictionary.Keys.Address(),Dictionary.Values.Uint(8));
    const codes=col.loadDict(Dictionary.Keys.Address(),Dictionary.Values.Cell());
    if(col.remainingBits||col.remainingRefs)return null;
    return (collectionValue,kindValue,itemHash,itemAddress,itemIndex)=>{try{
      if(typeof collectionValue!=="string"||typeof kindValue!=="string"||!Object.hasOwn(COLLECTION_CODES,kindValue))return false;
      const collection=Address.parse(collectionValue),policy=COLLECTION_CODES[kindValue];
      if((policy.collection&&collection.toRawString()!==policy.collection)||statuses.get(collection)!==1)return false;
    const codeCell=codes.get(collection);
    if(!codeCell)return false;
    const item=codeCell.beginParse();
    const kind=item.loadUint(8), code=item.loadRef(), hash=code.hash().toString("hex");
    return !item.remainingBits&&!item.remainingRefs&&kind===policy.kind&&policy.hashes.includes(hash)&&(!itemHash||hash===itemHash)&&
      (itemAddress===undefined || matchesItemStateInit(code,collection,itemAddress,itemIndex));
    }catch{return false;}};
  }catch{return null;}
}


export function normalizeItemHash(value:unknown):string|null{
  if(typeof value!=="string")return null;
  if(/^[a-f0-9]{64}$/i.test(value))return value.toLowerCase();
  try{const bytes=Buffer.from(value,"base64");return bytes.length===32?bytes.toString("hex"):null;}catch{return null;}
}
