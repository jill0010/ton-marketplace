import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join,resolve } from "node:path"
import { pathToFileURL } from "node:url"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const [, ,chrome,mode]=process.argv
assert.equal(mode,"w08")
assert.ok(chrome)
const resultBuild=await build({
  configFile:false,envDir:false,publicDir:false,plugins:[react(),tailwindcss()],
  define:{"process.env.NODE_ENV":JSON.stringify("production")},
  build:{write:false,lib:{entry:resolve("tests/w08/storefront-fixture.tsx"),name:"W08Fixture",formats:["iife"]}}
})
const {output}=Array.isArray(resultBuild)?resultBuild[0]:resultBuild
const [chunk]=output.filter(x=>x.type==="chunk")
const css=output.find(x=>x.fileName.endsWith(".css"))
assert.ok(chunk && css)
assert.ok(!Object.keys(chunk.modules).some(p=>/(@supabase|@tonconnect|lib\/supabase\.|useV4DisplayRate)/.test(p)),
  "fixture must not import live clients")
const logo=await readFile("public/gram-logo.svg")
const script=chunk.code.replaceAll("/gram-logo.svg","data:image/svg+xml;base64,"+logo.toString("base64"))
const dir=await mkdtemp(join(tmpdir(),"w08-browser-"))
try {
  const owner=join(dir,"owner.html")
  const built=spawnSync(process.execPath,["--experimental-strip-types","preview/w08/build.mjs",owner],
    {encoding:"utf8",timeout:60000})
  assert.equal(built.status,0,String(built.error??built.stderr).slice(-800))
  const page=join(dir,"index.html")
  await writeFile(page,`<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">
    <style>${css.source}</style><div id="root"></div><script>${script.replaceAll("</script","<\\/script")}</script>`)
  for(const [device,size] of [["mobile","390,844"],["desktop","1280,900"]]){
    const result=spawnSync(chrome,["--headless","--disable-background-networking","--disable-component-update",
      "--no-first-run","--no-default-browser-check","--force-device-scale-factor=1","--window-size="+size,
      "--user-data-dir="+join(dir,device),"--dump-dom",pathToFileURL(page).href],
    {encoding:"utf8",timeout:45000,maxBuffer:4000000})
    assert.equal(result.status,0,String(result.error??result.stderr).slice(-600))
    const body=result.stdout.match(/<body[^>]*>/)?.[0]
    assert.ok(body?.includes('data-result="PASS-12-'+device+'"'),device+" "+body)
    console.log("PASS W08",device,"6 categories x 2 sources; same layout, totals, order preview and payment HOLD")
    // Read actual rendered HTML from the local delivery, not source literals.
    for(const hash of ["#/","#/username/nebula","#/confirm/00000000-0000-4000-8000-000000000002","#/orders"]){
      const preview=spawnSync(chrome,["--headless","--disable-background-networking","--disable-component-update",
        "--no-first-run","--no-default-browser-check","--force-device-scale-factor=1","--window-size="+size,
        "--user-data-dir="+join(dir,"review-"+device),"--virtual-time-budget=2500",
        "--dump-dom",pathToFileURL(owner).href+hash],{encoding:"utf8",timeout:45000,maxBuffer:4000000})
      assert.equal(preview.status,0,String(preview.error??preview.stderr).slice(-500))
      const dom=preview.stdout.split('<div id="app">')[1]?.split("<script>")[0]??""
      assert.ok(dom.includes("设计反馈") && dom.includes("仅模拟数据"),"V1 shell "+device+hash)
      if(hash==="#/"){
        assert.equal((dom.match(/class="card"/g)??[]).length,16)
        assert.ok(dom.includes("极光蓝钻") && dom.includes("Pixel Bot"))
        assert.equal(dom.includes('class="bottom"'),device==="mobile")
      }else if(hash==="#/username/nebula"){
        assert.ok(dom.includes("出售价格") && dom.includes("资产资料") && dom.includes("@nebula") &&
          dom.includes("本站可信交易历史") && dom.includes("预览付款确认"))
      }else if(hash==="#/orders"){
        assert.ok(dom.includes("订单详情") && dom.includes("218") && dom.includes("复核中"))
      }else{
        assert.ok(dom.includes("350.2 GRAM") && dom.includes("无效地址"))
        assert.match(dom,/<button[^>]*disabled[^>]*>[^]*?付款未开放<\/button>/)
      }
    }
    console.log("PASS W08 V1",device,"off-chain detail, username alias, offline file, 16 listings, preview-only confirmation, historical orders")
  }
} finally {
  await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200})
}
