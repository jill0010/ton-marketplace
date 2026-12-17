import type {AdminNativeScope} from "./admin-native-scope.ts";
import {runBoundAdmin} from "./admin-operation-scope.ts";
const allowed=new Set(["v4_ops_bot_config","v4_ops_bot_expect_id","v4_ops_bot_status","v4_ops_bot_template_publish","v4_ops_bot_template_save","v4_ops_bot_template_snapshot","v4_ops_bot_unbind","v4_ops_business_detail","v4_ops_create_task","v4_ops_customer_bot_config","v4_ops_customer_bot_enqueue","v4_ops_customer_bot_snapshot","v4_ops_customer_lookup_config","v4_ops_customer_lookup_policy","v4_ops_fast_session_status","v4_ops_language_edit","v4_ops_language_publish","v4_ops_language_snapshot","v4_ops_open_session","v4_ops_redeem","v4_ops_reject_campaign","v4_ops_resume_session","v4_ops_revoke_member","v4_ops_root_invite","v4_ops_set_member","v4_ops_snapshot","v4_ops_support_detail","v4_ops_support_resolve","v4_ops_task_action","v4_ops_task_history","v4_ops_task_note","v4_ops_trade_broadcast_config","v4_ops_trade_broadcast_policy","v4_ops_translation_auto_policy","v4_ops_translation_enqueue","v4_ops_translation_hold","v4_ops_translation_policy","v4_ops_translation_review","v4_ops_translation_snapshot","v4_ops_ui_status","v4_ops_wallet_clear"]);
const reads=new Set(["v4_ops_bot_status","v4_ops_bot_template_snapshot","v4_ops_business_detail","v4_ops_customer_bot_snapshot","v4_ops_customer_lookup_policy","v4_ops_fast_session_status","v4_ops_language_snapshot","v4_ops_snapshot","v4_ops_support_detail","v4_ops_task_history","v4_ops_trade_broadcast_policy","v4_ops_translation_snapshot","v4_ops_ui_status"]);
export function workspaceRpcKind(name:string):"read"|"write"{
 if(!allowed.has(name))throw Error("Unreviewed workspace RPC");
 return reads.has(name)?"read":"write";
}
export type WorkspaceLease={expected:AdminNativeScope;read:()=>Promise<unknown>;live:()=>boolean;now:()=>number};
export async function runWorkspaceRpc<T>(d:WorkspaceLease,name:string,args:Record<string,unknown>,send:(name:string,body:string,token:string)=>Promise<T>,exclusive:<R>(live:()=>boolean,run:()=>Promise<R>)=>Promise<R>):Promise<T>{
 const kind=workspaceRpcKind(name);
 // Capture immutable serialized arguments before any asynchronous verification.
 const body=JSON.stringify(args);
 const run=()=>runBoundAdmin(d.expected,d.read,d.live,d.now,token=>send(name,body,token));
 return kind==="write"?exclusive(d.live,run):run();
}
