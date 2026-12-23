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
  // V1 remains a historical fixture. Validate the actual marketplace payload separately.
  const market=join(dir,"market.html")
  const compile=spawnSync(process.execPath,["--experimental-strip-types","preview/market/build.mjs",market],
    {encoding:"utf8",timeout:60000})
  assert.equal(compile.status,0,String(compile.error??compile.stderr).slice(-800))
  const delivery=await readFile(market,"utf8")
  assert.ok(delivery.includes('sandbox="allow-scripts"') && delivery.includes("设计反馈"))
  const payload=Buffer.from(delivery.match(/const embedded="([A-Za-z0-9+/=]+)"/)[1],"base64").toString("utf8")
  assert.ok(payload.includes("connect-src 'none'")&&!payload.includes("tonconnect:"))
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
    // Render the exact inner document in Chrome. The shell supplies the initial
    // MemoryRouter path via a validated HTML attribute, which dump-dom cannot enter.
    const inner=join(dir,"inner.html")
    for(const path of ["/","/?category=number","/?category=gift","/product/00000000-0000-4000-8000-000000000001",
      "/product/00000000-0000-4000-8000-000000000003",
      "/confirm/00000000-0000-4000-8000-000000000001","/username/nebula","/channels/manual/sample_bot_1","/channels/orders",
      "/confirm/00000000-0000-4000-8000-000000000002"]){
      // Pin the Chinese copy assertions here only. The delivered preview follows the browser.
      await writeFile(inner,payload.replace("<html ",'<html data-review-language="zh" data-review-path="'+path+'" '))
      const test=spawnSync(chrome,["--headless","--disable-background-networking","--disable-component-update",
        "--no-first-run","--no-default-browser-check","--force-device-scale-factor=1","--window-size="+size,
        "--user-data-dir="+join(dir,"original-"+device),"--virtual-time-budget=2500","--dump-dom",pathToFileURL(inner).href],
        {encoding:"utf8",timeout:45000,maxBuffer:4000000})
      assert.equal(test.status,0,String(test.error??test.stderr).slice(-500))
      const dom=test.stdout.split('<div id="root">')[1]?.split("<script>")[0]??""
      const has=(...labels)=>assert.ok(labels.every(s=>dom.includes(s)),device+path+" missing "+labels.filter(s=>!dom.includes(s)))
      has("FREEGMENT","Connect Telegram","Connect TON",">Premium<",'data-filter="language"',">CN<")
      assert.doesNotMatch(dom.match(/<header\b[\s\S]*?<\/header>/)?.[0]??"",/Telegram Premium/)
      assert.doesNotMatch(dom,/USDT|1250\.000000|256\.000000/)
      if(path==="/"){
        has("home-product-search","未上链资产","收藏用户名","收藏号码","收藏礼物","热门资产","群组/频道",
          "暂未开放交易","@design_planet","@sample_bot_1",'data-filter="status"','data-filter="sort"',">排序<")
        assert.doesNotMatch(dom,/全部类型|智能推荐|热门拍卖|data-filter="digits"/)
        const main=dom.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)?.[1]
        assert.ok(main?.includes("asset-toolbar"))
        const timedRows=main.match(/<tr\b[\s\S]*?<\/tr>/g).filter(row=>row.includes("listing-left"))
        assert.equal(timedRows.length,1)
        assert.match(timedRows[0],/@design_planet[\s\S]*所有权已验证[\s\S]*<time [^>]*><span>剩余 /)
        assert.doesNotMatch(main,/我的订单|>刷新<|href="\/channels\/orders"/)
        if(device==="mobile"){
          has('aria-haspopup="dialog"','class="account-drawer"',"了解商城",'rel="noopener noreferrer sponsored"')
          const drawer=dom.match(/<dialog\b[^>]*>([\s\S]*?)<\/dialog>/)?.[1]??""
          assert.match(drawer,/平台[\s\S]*关于[\s\S]*条款[\s\S]*隐私政策/)
          assert.match(drawer,/Connect TON[\s\S]*Connect Telegram/)
          assert.doesNotMatch(drawer,/我的用户名|我的订单|我的资产|Premium|选择语言|data-filter="language"|首页|href="\/ads"/)
          assert.match(dom,/class="phone-primary"[^>]*>[\s\S]*首页[\s\S]*>Premium<[\s\S]*广告[\s\S]*data-filter="language"[\s\S]*class="account-open"/)
          assert.equal(dom.match(/rel="noopener noreferrer sponsored"/g)?.length,1)
        }else{
          has("我的用户名")
          assert.doesNotMatch(dom,/class="account-drawer"/)
        }
        assert.match(dom,/首页[\s\S]*>Premium<[\s\S]*广告/)
        assert.match(dom,/你的资产，你的自由。[\s\S]*© [0-9]{4} Freegment\.[\s\S]*首页/)
      }else if(path==="/?category=number")has("home-product-search","+888 1234 8888","未上链资产","收藏礼物","625 GRAM",
        "热门号码","含4","listing-left",">排序<",'data-filter="digits"','data-filter="status"','data-filter="sort"')
      else if(path==="/?category=gift"){
        has("礼物系列","搜索系列","全部系列","#0216","#1012","gift-grid","热门礼物")
        if(device==="mobile"){
          has("gift-collections","gift-corners","gift-foot","<time")
          assert.equal(dom.match(/class="gift-tile"/g)?.length,4)
        }else has("128 GRAM")
      }
      else if(path.startsWith("/product/")&&path.endsWith("3")){
        has("+888 0111 5588","4,288 GRAM","ud-number","ud-purpose","SIM","ud-clock","已转移")
        assert.match(dom,/<dd class="ud-text"><bdi dir="ltr">\+888 0111 5588<\/bdi><\/dd>/)
        assert.equal(dom.includes('class="ud-subscribe"'),device==="mobile")
        if(device==="mobile")assert.match(dom,/class="ud-aux"[\s\S]*class="ud-subscribe"[\s\S]*class="ud-history"/)
      }
      else if(path.startsWith("/product/"))has("128 GRAM","资产资料","预览付款确认")
      else if(path==="/username/nebula"){
        has("@nebula","nebula.t.me","出售价格","资产资料","所有权历史","data-preview","购买","~$248.50","ud-clock",
          "返回上一页","订阅更新","匿名议价","联系卖家","分享赚收益","已转移")
        assert.equal(dom.includes("ud-tabs"),device==="mobile")
        assert.equal(dom.includes('class="ud-subscribe"'),device==="mobile")
      }
      else if(path==="/channels/orders")has("218","FG-260")
      else if(path.startsWith("/confirm/")){
        has(path.endsWith("1")?"128 GRAM":"350.2 GRAM","无效地址")
        assert.match(dom,/<button[^>]*data-payment[^>]*disabled/)
      }else{
        has("Pixel Bot","暂未开放交易")
        assert.match(dom,/<button[^>]*data-preview[^>]*disabled/)
      }
    }
    console.log("PASS W08 original Freegment",device,"home, toolbar, responsive account navigation, numeric rows, username, Bot HOLD, orders and confirmation")
    // Read actual rendered HTML from the local delivery, not source literals.
    for(const hash of ["#/","#/confirm/00000000-0000-4000-8000-000000000002","#/orders"]){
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
      }else if(hash==="#/orders"){
        assert.ok(dom.includes("订单详情") && dom.includes("218") && dom.includes("复核中"))
      }else{
        assert.ok(dom.includes("350.2 GRAM") && dom.includes("无效地址"))
        assert.match(dom,/<button[^>]*disabled[^>]*>[^]*?付款未开放<\/button>/)
      }
    }
    console.log("PASS W08 V1",device,"offline file, 16 listings, preview-only confirmation, historical orders")
  }
} finally {
  await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200})
}
