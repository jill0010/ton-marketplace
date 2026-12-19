// Review-only SDK adapter. No restore, transaction or arbitrary signing method is exposed.
import {TonConnect,CHAIN} from "npm:@tonconnect/sdk@5.1.2";
import {createStagingLifecycle} from "./staging-sdk-lifecycle.ts";
type Ports=Pick<Parameters<typeof createStagingLifecycle>[0],"policy"|"payload"|"verify"|"onState">;
export function createStagingSdkConnection(p:Ports){
 return createStagingLifecycle({...p,now:()=>Math.floor(Date.now()/1000),schedule:tick=>{const t=setInterval(tick,1000);return ()=>clearInterval(t)},createDriver:(manifestUrl,storage)=>{
  const sdk=new TonConnect({manifestUrl,storage});sdk.setConnectionNetwork(CHAIN.TESTNET);
  return {current:()=>sdk.wallet,subscribe:(observe,fail)=>sdk.onStatusChange(observe,fail),
   connect:payload=>sdk.connect({universalLink:"https://app.tonkeeper.com/ton-connect",bridgeUrl:"https://bridge.tonapi.io/bridge"},{request:{tonProof:payload}}),
   stop:()=>{try{if(sdk.connected)void sdk.disconnect().catch(()=>{})}finally{try{sdk.pauseConnection()}catch{/* local state sealed */}}}
  };
 }});
}
