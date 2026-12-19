// This separate module executes before importing React or the application
// bundle. A dependency evaluation failure must reach the same failing
// result endpoint as assertion failures, not become an opaque timeout.
// No change to CSP, sandbox, network isolation, allowed business actions,
// test count or 45-second harness deadline.
let reported=false;
const describe=x=>String(x?.stack??x?.message??x??"unknown browser error").slice(0,2500);
async function report(value){
 if(reported)return;
 reported=true;
 const res=await fetch("/result",{method:"POST",body:JSON.stringify(value)});
 if(!res.ok)throw Error("Browser result rejected");
}
globalThis.reportAuctionFixture=report;
function fail(stage,error){void report({ok:false,stage,error:describe(error),results:[]})}
window.addEventListener("error",event=>fail("browser error",event.error??event.message));
window.addEventListener("unhandledrejection",event=>fail("unhandled rejection",event.reason));
window.addEventListener("securitypolicyviolation",event=>fail("CSP violation",event.violatedDirective+" "+event.blockedURI));
try{
 if(!document.body)throw Error("Missing fixture document body");
 await import("/sdk-bundle.mjs");
 if(!reported)throw Error("Auction fixture finished without a result");
}catch(error){await report({ok:false,stage:"application module import or evaluation",error:describe(error),results:[]})}
