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
const checks = [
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
    pass: /disabled=\{!v3MainnetCheckoutEnabled\|\|v3MainnetQuoteBusy\|\|v3MainnetOrderWatching\}/.test(productPage) &&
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
