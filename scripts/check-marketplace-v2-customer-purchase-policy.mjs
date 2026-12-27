import { readFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const productPage = await readFile(
  path.join(root, "src/pages/ProductPage.tsx"),
  "utf8",
);
const stateFunction = await readFile(
  path.join(root, "supabase/functions/marketplace-v2-state/index.ts"),
  "utf8",
);

const delistFunction = await readFile(path.join(root,"supabase/functions/publish-nft-product/index.ts"),"utf8");
const exactIndex = "78531568021519672347004675612848723867291988260897347665098621449652078271102";
const delistFlow = productPage.slice(productPage.indexOf("  async function checkSellerDelist("),productPage.indexOf("  async function readV3TestnetOrderStatus()"));
const checks = [
  {
    name: "seller return observation does not wait for the wallet bridge",
    pass: /localStorage\.setItem\(key,attempt\);[\s\S]*?void tonConnectUI\.sendTransaction\(/.test(delistFlow) &&
      !/await\s+Promise\.race|await\s+tonConnectUI\.sendTransaction/.test(delistFlow) &&
      /\{ modals: \[\], notifications: \[\] \}/.test(delistFlow) &&
      /finally\{delistInFlight\.current=false;setDelistBusy\(false\);\}/.test(delistFlow) &&
      /window\.setInterval\(refresh,5000\)/.test(delistFlow) &&
      /if\(data\.delisted===true\)\{[\s\S]*?localStorage\.removeItem\(key\);[\s\S]*?navigate\("\/assets",\{replace:true\}\)/.test(delistFlow) &&
      /const sameAttempt=\(\)=>current\(\)&&localStorage\.getItem\(key\)===attempt/.test(delistFlow),
  },
  {
    name: "delist uses centered themed confirmation before fresh seller preflight",
    pass: !/window\.confirm\(/.test(productPage) &&
      /<dialog ref=\{dialog\}/.test(productPage) &&
      /element\.showModal\(\)/.test(productPage) &&
      /onConfirm=\{\(\)=>\{setDelistConfirmation\(null\);void checkSellerDelist\(true\)\}\}/.test(productPage) &&
      /delistConfirmation\.productId===product\.id/.test(productPage) &&
      /delistConfirmation\.seller===Address\.parse\(walletAddress\)\.toRawString\(\)/.test(productPage) &&
      /Unused execution funds are not automatically returned/.test(productPage),
  },
  {
    name: "seller delist preserves exact uint256 and uint64 database fields",
    pass: BigInt(Number(exactIndex)) !== BigInt(exactIndex) &&
      /item_index::text,marketplace_contract_address,marketplace_product_id::text,marketplace_query_id::text,escrow_id::text,price::text/.test(delistFunction) &&
      /typeof row\.item_index!=="string"/.test(delistFunction) &&
      /product\.itemIndex!==BigInt\(row\.item_index\)/.test(delistFunction),
  },
  {
    name: "untouched seller listings do not poll return status or block the Delist button",
    pass: /if\(!pending\)return;\s*void delistWatchRef\.current\(\)/.test(productPage) &&
      /if\(send\)setDelistBusy\(true\)/.test(productPage),
  },
  {
    name: "production purchase uses one customer button; seller cannot buy own listing",
    pass: /product\.status==="listed" && \(isSeller \?/.test(productPage) &&
      /product\.deliveryMode !== "escrow" \|\| isSeller/.test(productPage) &&
      !/Prepare my V3 purchase \(no payment\)|View my purchase progress|Current on-chain owner \(may be escrow\)/.test(productPage),
  },
  {
    name: "seller delisting requires authenticated seller and returned NFT before database synchronization",
    pass: /row\.seller_wallet_raw!==seller/.test(delistFunction) &&
      /identity\.network!=="-239"/.test(delistFunction) &&
      /orderId!==0n/.test(delistFunction) &&
      /product\.status===5&&record\.status===5&&owner===seller/.test(delistFunction) &&
      /\.eq\("status","listed"\)\.eq\("seller_wallet_raw",seller\)/.test(delistFunction),
  },
  {
    name: "escrow checkout remains visibly disabled",
    pass: /disabled=\{displayPrice===null\|\|!v3MainnetCheckoutEnabled\|\|v3MainnetQuoteBusy\|\|v3MainnetOrderWatching\}/.test(productPage) &&
      /Purchase currently unavailable\./.test(productPage),
  },
  {
    name: "escrow checkout remains subject to backend S09 release approval",
    pass: /if \(!v3MainnetCheckoutEnabled \|\| !v3MainnetReleaseRef\.current\)/.test(productPage) &&
      /release\.checkout_enabled !== true/.test(productPage) &&
      /marketplace-v3-mainnet-purchase-intent/.test(productPage) &&
      /v3MainnetReleaseRef\.current/.test(productPage),
  },
  {
    name: "manual checkout remains restricted to manual-delivery products",
    pass: /product\.deliveryMode === "manual"\s*\?/.test(productPage),
  },
  {
    name: "read-only marketplace state endpoint has no purchase action",
    pass: !/body\.action\s*===\s*["']buy-product["']/.test(stateFunction),
  },
  {
    name: "frontend product page does not dispatch V2 purchase transactions",
    pass: !/buildBuyProductV2Payload|MARKETPLACE_V2_PURCHASE_ENABLED/.test(productPage),
  },
];

let failed = false;
for (const check of checks) {
  console.log(`${check.pass ? "PASS" : "FAIL"}: ${check.name}`);
  if (!check.pass) failed = true;
}
if (failed) process.exit(1);
console.log("Marketplace V2 customer purchase safety policy passed.");
