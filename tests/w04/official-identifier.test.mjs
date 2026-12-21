import test from "node:test";
import assert from "node:assert/strict";
import {parseOfficialInput,exactOfficialResolutions} from "../../src/lib/w04OfficialIdentifier.ts";
import {createOfficialGiftLocator,giftAddressFromPage} from "../../supabase/functions/_shared/w04-official-gift-locator.mjs";
const raw="0:"+"a".repeat(64),other="0:"+"b".repeat(64),key="ton:nft:"+raw;
test("convenient typed identifiers, retaining canonical addresses and stable peer IDs",()=>{
 for(const value of ["@Fixture_Name","fixture_name","https://t.me/Fixture_Name","t.me/fixture_name/"])assert.deepEqual(parseOfficialInput("username",value),{identifier:"fixture_name"});
 assert.deepEqual(parseOfficialInput("phone_number","+888 1234-5678"),{identifier:"88812345678"});
 assert.deepEqual(parseOfficialInput("gift","https://t.me/nft/PlushPepe-123"),{identifier:"plushpepe-123"});
 assert.deepEqual(parseOfficialInput("gift","PlushPepe-123"),{identifier:"plushpepe-123"});
 for(const kind of ["channel","group"]){assert.deepEqual(parseOfficialInput(kind,"https://t.me/Fixture_Chat"),{identifier:"@fixture_chat"});assert.deepEqual(parseOfficialInput(kind,"-100123"),{assetKey:"telegram:chat:-100123"});}
 assert.deepEqual(parseOfficialInput("gift",raw),{assetKey:key});assert.deepEqual(parseOfficialInput("username","A".repeat(48),()=>raw),{assetKey:key});
 for(const [kind,value] of [["username","https://evil.invalid/fixture_name"],["username","https://t.me/fixture_name?x=1"],["gift","https://t.me/nft/fake-123?x=1"],["gift","https://evil.invalid/nft/fake-123"],["gift","-1:"+"a".repeat(64)],["phone_number","+888123"],["bot","@fixture_bot"],["group","https://t.me/+privateInvite"]])assert.throws(()=>parseOfficialInput(kind,value));
 assert.throws(()=>parseOfficialInput("gift","A".repeat(48),()=>{throw Error("test-only")}));
});
test("resolved batch requires exact per-alias response and distinct canonical assets",()=>{
 const a={kind:"username",identifier:"fixture_name"},b={kind:"gift",identifier:"plushpepe-123"},ok=[{...b,assetKey:"ton:nft:"+other},{...a,assetKey:key}];
 assert.equal(exactOfficialResolutions(ok,[a,b]).get("username:fixture_name"),key);
 for(const rows of [[ok[0]], [{...ok[0],assetKey:key},ok[1]], [{...ok[0],owner:"private"},ok[1]], [{...ok[0],assetKey:"telegram:chat:-123"},ok[1]], [{...ok[0],identifier:"fake-123"},ok[1]]])assert.throws(()=>exactOfficialResolutions(rows,[a,b]));
});
const html=(inner,title="Plush Pepe #123")=>`<html><head><title>${title}</title></head><body>${inner}</body></html>`;
const row=(label,value)=>`<tr><th>${label}</th><td>${value}</td></tr>`;
test("gift page locator rejects owner-only, wrong identity, and conflicting explicit addresses",()=>{
 const good=html(`<table>${row("Owner",other)}${row("NFT address",raw)}</table>`);
 assert.equal(giftAddressFromPage(good,"plushpepe-123",x=>x),key);
 const link=html(`<a href="https://tonviewer.com/${raw}">View NFT on TON</a>`);
 assert.equal(giftAddressFromPage(link,"plushpepe-123",x=>x),key);
 for(const h of [html(row("Owner",raw)),html(row("NFT address",raw),"Other Gift #123"),html(row("NFT address",raw)+row("Gift address",other)),html(`<a href="https://evil.invalid/${raw}">View NFT on TON</a>`)])assert.throws(()=>giftAddressFromPage(h,"plushpepe-123",x=>x));
});
test("gift fallback uses fixed HTTPS path, no redirects, no arbitrary URL or unbounded response",async()=>{
 let calls=0;const locator=createOfficialGiftLocator({normalizeAddress:x=>x,fetcher:async(url,opts)=>{
  calls++;assert.equal(url,"https://t.me/nft/plushpepe-123");assert.equal(opts.redirect,"error");assert.ok(opts.signal);return new Response(html(row("NFT address",raw)));
 }});
 assert.equal(await locator("plushpepe-123"),key);await assert.rejects(locator("https://evil.invalid/nft/x"));assert.equal(calls,1);
 const oversized=createOfficialGiftLocator({normalizeAddress:x=>x,fetcher:async()=>new Response("x".repeat(1000001))});
 await assert.rejects(oversized("plushpepe-123"));
});
