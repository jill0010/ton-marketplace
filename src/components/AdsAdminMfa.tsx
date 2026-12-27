import type {ReactNode} from "react";
import {supabase} from "../lib/supabase";
import {NativeAdminMfa} from "./NativeAdminMfa";

// Preserve the ordinary admin entry's existing default client. W04 imports
// NativeAdminMfa directly so the legacy client is never initialized there.
export function AdsAdminMfa({children,client=supabase,title="Ads 管理员安全验证"}:{children:ReactNode;client?:typeof supabase;title?:string}){
 return <NativeAdminMfa client={client} title={title}>{children}</NativeAdminMfa>;
}
