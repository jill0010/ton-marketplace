import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {buildSignedAnchor} from "../_shared/v4-signed-anchor.ts";
import {v4ControlAllows} from "../_shared/v4-admin-control.ts";
import {createPurchaseIntentHandler} from "./handler.ts";
Deno.serve(createPurchaseIntentHandler({env:key=>Deno.env.get(key),client:createClient,now:Date.now,fetcher:fetch,control:v4ControlAllows,signAnchor:buildSignedAnchor}));
