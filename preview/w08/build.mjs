import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {resolve} from "node:path"
import {pathToFileURL} from "node:url"
import {build} from "vite"
import react from "@vitejs/plugin-react"
import {fixtures} from "./fixtures.mjs"

export async function previewHtml(){
  const snapshot=await fixtures()
  const built=await build({configFile:false,envDir:false,publicDir:false,plugins:[react()],
    define:{"process.env.NODE_ENV":JSON.stringify("production"),FIXTURES:JSON.stringify(snapshot)},
    build:{write:false,lib:{entry:resolve("preview/w08/OwnerPreview.tsx"),name:"OwnerPreview",formats:["iife"]}}})
  const {output}=Array.isArray(built)?built[0]:built
  const chunks=output.filter(o=>o.type==="chunk")
  assert.equal(chunks.length,1)
  const chunk=chunks[0]
  assert.ok(!Object.keys(chunk.modules).some(p=>/(@supabase|@tonconnect|lib\/supabase\.|useV4DisplayRate|w08-storefront-(session|read)|w07-official-orders)/.test(p)))
  let script=chunk.code
  const css=output.find(x=>x.fileName.endsWith(".css")).source
  for(const name of ["gram-logo.svg","favicon.svg"]){
    const content=await readFile("public/"+name)
    script=script.replaceAll("/"+name,"data:image/svg+xml;base64,"+content.toString("base64"))
  }
  assert.doesNotMatch(script,/0:[0-9a-f]{64}|supabase\.co|sb_publishable_|tonconnect:|fetch\(|XMLHttpRequest/)
  assert.doesNotMatch(css,/@import|url\(/)
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<link rel="icon" href="data:,"><title>Freegment · 商城设计预览 V1</title>
<style>${css}</style></head><body><div id="app"></div><noscript>请用启用了 JavaScript 的浏览器打开本地文件。</noscript>
<script>${script.replaceAll("</script","<\\/script")}</script></body></html>`
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  assert.ok(process.argv[2]?.endsWith(".html"))
  await writeFile(process.argv[2],await previewHtml())
}
