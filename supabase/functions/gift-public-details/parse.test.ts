import { issuedFrom, fragmentFields, giftSlug, addressIn, telegramFields, identityMatches } from "./parse.ts";
const assert=(v:unknown)=>{if(!v)throw Error("assertion failed");};
const a="0:"+"a".repeat(64), b="0:"+"b".repeat(64);
Deno.test("quantity requires labelled pair",()=>{
  assert(issuedFrom("<table><tr><th>Quantity</th><td>12,345 of 20,000</td></tr></table>")==="12345 of 20000");
  assert(issuedFrom("<tr><th>Quantity</th><td>30 of 20</td></tr>")===null);
  assert(issuedFrom("<tr><th>Number</th><td>1 of 2</td></tr>")===null);
});
Deno.test("fragment table matches explicit headings and never guesses prices",()=>{
  const html='<table><tr><th>Owner</th><td><a href="https://tonviewer.com/'+a+'">owner</a></td></tr></table><h2>Ownership History</h2><table><tr><th>Sale Price</th><th>Date</th><th>Buyer</th></tr><tr><td>Transferred</td><td>2 Jul 2026 at 00:35</td><td>'+b+'</td></tr><tr><td>88,888</td><td>1 Jul 2026 at 10:10</td><td>'+a+'</td></tr><tr><td>unknown</td><td>1 Jul 2026 at 10:10</td><td>'+a+'</td></tr></table>';
  const data=fragmentFields(html);assert(data.owner===a&&data.history.length===2&&data.history[0].amount===null&&data.history[1].amount==="88888");
  assert(addressIn(a+" "+b)===null);
});
Deno.test("only canonical gift URLs and indexed title",()=>{
  assert(giftSlug({telegram_url:"https://t.me/nft/MoodPack-55345"},"",null,false)==="MoodPack-55345");
  assert(giftSlug({telegram_url:"https://evil.example/nft/MoodPack-55345"},"",null,false)===null);
  assert(giftSlug({},"Mood Pack #55345",null,true)==="MoodPack-55345");
});

Deno.test("actual Telegram quantity format and display-name owner",()=>{
 const html='<title>Mood Pack #55345</title><table><tr><th>Owner</th><td>MRKT Bank</td></tr><tr><th>Model</th><td>Grand Slam <mark>2.5%</mark></td></tr><tr><th>Quantity</th><td>185&nbsp;361/198&#8239;560 issued</td></tr></table>';
 const data=telegramFields(html,"MoodPack-55345");
 assert(data.owner==="MRKT Bank"&&data.ownerAddress===null&&data.nftAddress===null&&data.issued==="185361 of 198560");
 assert(data.attributes.model==="Grand Slam 2.5%");
 assert(!identityMatches("<title>Buy and Sell Usernames</title>","MoodPack-55345"));
});
Deno.test("owner wallet must never be used as NFT address",()=>{
 const html='<title>Mood Pack #55345</title><tr><th>Owner</th><td>'+a+'</td></tr><tr><th>NFT address</th><td>'+b+'</td></tr>';
 const data=telegramFields(html,"MoodPack-55345");assert(data.ownerAddress===a&&data.nftAddress===b);
});
