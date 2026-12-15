import {readFileSync} from "node:fs";import assert from "node:assert/strict";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const base=JSON.parse(read("src/lib/public-language-pack.json")),extra=JSON.parse(read("src/lib/public-ui-copy.json"));
const langs=["en","zh","zh-TW","ru","ar","ja","fr","es"],keys=new Set(Object.values(base).map(x=>x.en));
for(const [en,values] of Object.entries(extra)){
 assert.ok(!keys.has(en),"duplicate "+en);keys.add(en);assert.equal(values.en,en);assert.deepEqual(Object.keys(values).sort(),[...langs].sort());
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
