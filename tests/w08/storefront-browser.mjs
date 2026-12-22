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
  }
} finally {
  await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200})
}
