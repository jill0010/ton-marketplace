// Review-only browser composition. Explicit user action only; broadcast is advisory.
import {bindRecoverySignal,recoverFromExplicitAction} from "./recovery-signal.ts";
import {browserExclusive} from "./cross-tab.ts";
type Ports=Omit<Parameters<typeof recoverFromExplicitAction>[0],"exclusive">;
export function connectBrowserRecovery(p:Ports){
 if(typeof BroadcastChannel!=="function")throw Error("Cross-tab coordination unavailable");
 const channel=new BroadcastChannel("r5-identity-state-v1");
 const signal=bindRecoverySignal(channel,p.sealLocal);
 return {recover:()=>recoverFromExplicitAction({...p,exclusive:browserExclusive},signal.notify),dispose:()=>signal.dispose()};
}
