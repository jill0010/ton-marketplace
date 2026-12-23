import assert from "node:assert/strict"
import test from "node:test"
import { marketLanguages, resolveMarketLanguage } from "../../src/lib/market-language.ts"

test("W08 shared menu order is fixed and every saved choice wins, including English", () => {
  const keys = ["en","ru","zh","zh-TW","ar","es","fr","ja"]
  for (const key of keys) assert.equal(resolveMarketLanguage(key, ["de-DE","ja-JP","ar"]), key)
  assert.deepEqual(Object.keys(marketLanguages), keys)
  assert.deepEqual(Object.values(marketLanguages),
    ["English","Русский","简体中文","繁體中文","العربية","Español","Français","日本語"])
})

test("W08 first visit uses the first supported preference, then English", () => {
  for (const [tag, expected] of [
    ["en-GB","en"],["ru-RU","ru"],["zh","zh"],["zh-SG","zh"],["zh-CN","zh"],
    ["zh-Hans-HK","zh"],["zh-Hant-CN","zh-TW"],["zh-Hant","zh-TW"],
    ["zh-HK","zh-TW"],["zh-MO","zh-TW"],["zh-tw","zh-TW"],["ar-EG","ar"],
    ["es-419","es"],["fr-CA","fr"],["ja-JP","ja"]
  ]) assert.equal(resolveMarketLanguage(null, ["de-DE","invalid_tag",tag,"en-US"]), expected)
  assert.equal(resolveMarketLanguage("constructor", ["it-IT","fr","ru"]), "fr")
  assert.equal(resolveMarketLanguage("bad", ["de","ko-KR"]), "en")
  assert.equal(resolveMarketLanguage(null, []), "en")
})
