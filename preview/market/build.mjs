import {auctionResources} from "./auction-resources.ts"
import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {resolve} from "node:path"
import {build} from "vite"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import {fixtures} from "../w08/fixtures.mjs"

// No alternative page implementation. Substitute service boundaries in this build only.
const {catalog,orders,previews}=await fixtures()
// One isolated R8 display sample. Keep the reference and reserve supplied by
// the original fixture. The legacy gallery and customer data stay untouched.
const number=catalog.items.find(row=>row.kind==="phone_number"&&row.productId.endsWith("0003"))
assert.ok(number&&number.priceMode==="fixed_gram")
Object.assign(number,{title:"88801115588",description:"+888 0111 5588",priceUnits:"4288000000000"})
const quote=previews[number.productId]
quote.totalNano=String(BigInt(number.priceUnits)+BigInt(quote.extraNano))
const mock=resolve("preview/market/snapshot.tsx")
const result=await build({configFile:false,envDir:false,publicDir:false,
  plugins:[react(),tailwindcss(),{name:"offline-language",enforce:"pre",
    transform(code,id){
      // Only the offline fixture includes unavailable Bots. Never represent them as approved.
      if(id.endsWith("/src/pages/HomePage.tsx"))return code.replace('t("{count} listed","{count} 件在售")','t("{count} demo items","{count} 件模拟商品")')
    }}],
  resolve:{alias:[{find:/^(?:\.\.\/|\.\/)(?:(?:lib|hooks|services)\/)?(?:supabase|ads|products|ConnectTelegramButton|ConnectTonButton|GiftDetailMedia|useVerifiedTonWallet)$/,replacement:mock}]},
  define:{"process.env.NODE_ENV":JSON.stringify("production"),SNAPSHOT:JSON.stringify({catalog,orders,previews}),INITIAL:"window.initialMarketPath"},
  build:{write:false,lib:{entry:resolve("preview/market/App.tsx"),name:"Market",formats:["iife"]}}})
const {output}=Array.isArray(result)?result[0]:result
const chunks=output.filter(o=>o.type==="chunk")
assert.equal(chunks.length,1)
const [chunk]=chunks
const ids=Object.keys(chunk.modules)
for(const file of ["components/Layout","pages/HomePage","components/AnimatedBrand","components/AdsDisplay",
  "components/OffchainHomeListings","components/ProductCard","components/OffchainMarketFrame","components/UnifiedStorefront"])
  assert.ok(ids.some(p=>p.endsWith("/src/"+file+".tsx")),file)
assert.ok(!ids.some(p=>/(@supabase|@tonconnect|lib\/supabase\.|services\/products\.|w08-storefront-(session|read)|w07-official-orders|OwnerPreview|Artwork\.tsx)/.test(p)))
const logo=(await readFile("public/gram-logo.svg")).toString("base64")
const code=chunk.code.replaceAll("/gram-logo.svg","data:image/svg+xml;base64,"+logo)
const css=output.find(o=>o.fileName.endsWith(".css")).source
assert.doesNotMatch(code,/0:[0-9a-f]{64}|supabase\.co|sb_publishable_|tonconnect:|fetch\(|XMLHttpRequest/)
assert.doesNotMatch(css,/@import|url\(/)
const csp="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"
const inner=`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="format-detection" content="telephone=no"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>${css}</style></head><body><div id="root"></div>
<script>window.initialMarketPath=window.name||"/";${code.replaceAll("</script","<\\/script")}</script></body></html>`
const outputFile=process.argv[2]
assert.ok(outputFile?.endsWith(".html"))
const shell=await readFile("preview/market/review.html","utf8")
await writeFile(outputFile,shell.replace("__AUCTION_LINKS__",JSON.stringify(Object.values(auctionResources))).replace("__EMBED__",Buffer.from(inner).toString("base64")))
