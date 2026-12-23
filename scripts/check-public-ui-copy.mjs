import {readFileSync} from "node:fs";import assert from "node:assert/strict";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const base=JSON.parse(read("src/lib/public-language-pack.json")),extra=JSON.parse(read("src/lib/public-ui-copy.json"));
const langs=["en","zh","zh-TW","ru","ar","ja","fr","es"],keys=new Set(Object.values(base).map(x=>x.en));
// These menu entries share English captions with the footer but have distinct translations.
const menuLabels=new Map([["Account invitation rewards","Invite & Earn"],["Account support","Support"]]);
for(const [key,label] of menuLabels)assert.equal(extra[key]?.en,extra[label]?.en);
for(const [en,values] of Object.entries(extra)){
 assert.ok(!keys.has(en),"duplicate "+en);keys.add(en);assert.equal(values.en,menuLabels.get(en)??en);assert.deepEqual(Object.keys(values).sort(),[...langs].sort());
 for(const lang of langs){const v=values[lang];assert.ok(typeof v==="string"&&v.trim()&&v.length<=500);assert.ok(!/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/.test(v));
 for(const word of ["Telegram","Premium","TON","GRAM","USDT","USDC","NFT","CPC","UTC","{count}"])assert.equal(v.split(word).length,en.split(word).length,en+" "+lang+" "+word);
 }
}
for(const k of ["NFT MARKET","Explore Usernames, Numbers, Gifts and Telegram Premium","Browse digital assets and marketplace services.","Off-chain Assets","Popular Numbers","Popular Usernames","Popular Gifts","{count} listed","Support","Invite & Earn","Your Assets. Your Freedom.","CPC budget and delivery","Authorize rates and start delivery"])assert.ok(keys.has(k),k);
const home=read("src/pages/HomePage.tsx"),layout=read("src/components/Layout.tsx"),display=read("src/components/AdsDisplay.tsx"),brand=read("src/components/AnimatedBrand.tsx");
assert.ok(!home.includes('<AdSlot placement="mobile"'));assert.equal((display.match(/<AdSlot placement="mobile"\/>/g)||[]).length,1);assert.equal((layout.match(/<MobileAdBanner\/>/g)||[]).length,1);assert.ok(brand.includes('dir="ltr"')&&brand.includes('textAnchor="start"'));assert.ok(!/Impression confirmed|Confirming impression|Not eligible for billing|Confirming click/.test(display));
assert.ok(display.includes('cpc-view-visible')&&display.includes('guest-view-visible')&&display.includes('cpc-click')&&display.includes('guest-click'));
console.log("Verified "+Object.keys(extra).length+" supplemental UI entries, screenshot coverage, single mobile mount, RTL brand and hidden technical labels. This is not exhaustive translation coverage.");

// Assert the actual admin input validation accepts ordinary decimal integer seconds.
const admin=read("src/pages/AdsAdminPage.tsx");
const intervalPattern=admin.match(/interval&&\(!\/([^/]+)\/\.test\(interval\)/)?.[1];
assert.ok(intervalPattern,"missing interval input validation");
const intervalRegex=new RegExp(intervalPattern);
for(const v of ["20","30","120"])assert.ok(intervalRegex.test(v),"normal interval rejected: "+v);
for(const v of ["30.5","3e1","-30","abc"])assert.ok(!intervalRegex.test(v),"invalid interval syntax: "+v);

// Explicit public-surface regression guard: count distinct literal t(en, zh)
// keys not covered by either bundled pack. The allowed gap is zero on every audited surface,
// not silently translated by a runtime service. Dynamic keys and hard-coded
// JSX text are outside this check and require separate visual/manual review.
const debt={
 "src/components/Layout.tsx":0,"src/components/ConnectTonButton.tsx":0,
 "src/components/ConnectTelegramButton.tsx":0,"src/components/AdsDisplay.tsx":0,
 "src/components/RouteErrorBoundary.tsx":0,"src/App.tsx":0,
 "src/pages/HomePage.tsx":0,"src/components/MarketCategories.tsx":0,"src/components/OffchainHomeListings.tsx":0,"src/pages/MarketplaceInfoPage.tsx":0,
 "src/pages/InvitePage.tsx":0,"src/pages/TelegramLoginPage.tsx":0,
 "src/pages/MyProfilePage.tsx":0,"src/pages/ActiveSessionsPage.tsx":0,
 "src/pages/MyBidsPage.tsx":0,"src/pages/OffchainRecipientPage.tsx":0,"src/pages/OffchainIntentRecipientPage.tsx":0,"src/components/OffchainPurchaseIntent.tsx":0,
 "src/pages/PremiumPage.tsx":0,"src/pages/PremiumHistoryPage.tsx":0,
 "src/pages/AssetsPage.tsx":0,"src/pages/ProductPage.tsx":0,
 "src/pages/PublishPage.tsx":0,"src/pages/AdsPage.tsx":0,
 "src/pages/OffchainMarketPage.tsx":0,"src/pages/OffchainAssetsPage.tsx":0,"src/components/LinkedTelegramAssets.tsx":0,
 "src/pages/OffchainOrdersPage.tsx":0,"src/pages/AuctionPage.tsx":0,
 "src/pages/FragmentCatalogPage.tsx":0
};
let total=0;for(const [path,max] of Object.entries(debt)){
 const missing=new Set([...read(path).matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*\)/g)].map(m=>JSON.parse('"'+m[1]+'"')).filter(k=>!keys.has(k)));
 assert.ok(missing.size<=max,path+" missing static translation: "+[...missing].join("; "));
 if(missing.size)console.log(path+": "+missing.size+" remaining literal keys");
 total+=missing.size;
}
for(const [en,v] of Object.entries(extra)){
 // Commands and explicit placeholders in supplemental entries must not change.
 const protectedTokens=en.match(/(?:@[A-Za-z0-9_]+|\/[a-z][a-z0-9_]+|\{[a-z][a-z0-9_]*\})/g)||[];
 for(const token of new Set(protectedTokens))for(const lang of langs)
  assert.equal(v[lang].split(token).length,en.split(token).length,en+" "+lang+" "+token);
}
console.log("Audited "+Object.keys(debt).length+" public surfaces; "+total+" legacy literal-key gaps remain (not unique across files).");

// Canonical stored notices and explicit enum labels must exist in the same bundled dictionary.
const business=read("src/lib/public-business-copy.ts");
for(const m of business.matchAll(/\["((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\]/g))assert.ok(keys.has(JSON.parse('"'+m[1]+'"')),"missing business label: "+m[1]);
for(const path of Object.keys(debt))for(const m of read(path).matchAll(/\brememberCopy\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*\)/g))assert.ok(keys.has(JSON.parse('"'+m[1]+'"')),"missing stored copy: "+path+" "+m[1]);
assert.ok(!read("src/pages/AuctionPage.tsx").includes('row.state.replaceAll("_"," ")'));
assert.ok(!/\{c\.status\}|\{a\.state\}|\{c\.placement\}/.test(read("src/pages/AdsPage.tsx")));
const app=read("src/App.tsx");assert.ok(app.includes('language:"zh",setLanguage:()=>{}' )&&app.includes('active=admin?"zh":language')&&app.includes('active==="ar"?"rtl":"ltr"'));
assert.ok(read("src/index.css").includes(".public-business-content")&&layout.includes("public-business-content"));

// The fourth home category shares the existing search and category buttons.
const offchainHome=read("src/components/OffchainHomeListings.tsx");
const categories=read("src/components/MarketCategories.tsx");
assert.ok(home.includes('category === "offchain"')&&home.includes("offchainSelected ? (")&&home.includes("<OffchainHomeListings"));
assert.match(home,/<MarketCategories\b[^>]*\bselectCategory=\{selectCategory\}/);
assert.ok(categories.includes('type:"offchain"')&&categories.includes('onClick={() => selectCategory(category.type)}'));
assert.ok(home.includes("marketQuery = offchainSelected ? searchQuery")&&home.includes("unifiedOffchainCatalog(")&&home.includes("offchainTotal")&&home.includes("marketPageFromSnapshot(")&&!home.includes('to="/channels"'));
assert.ok(offchainHome.includes("items.map(item=>")&&offchainHome.includes("item.source===\"customer\"?")&&!offchainHome.includes("ManualOffchainDisplay")&&offchainHome.includes("<table")&&offchainHome.includes('"/channels/"+encodeURIComponent(item.chat_id)'));
assert.ok(app.includes('<Route path="/channels" element={<Navigate to="/?category=offchain" replace/>}/>')&&app.includes('path="/channels/:chatId"'));
assert.ok(read("src/pages/OffchainMarketPage.tsx").includes('const marketPath = "/?category=offchain"') && read("src/pages/OffchainMarketPage.tsx").includes("navigate(marketPath)"));
