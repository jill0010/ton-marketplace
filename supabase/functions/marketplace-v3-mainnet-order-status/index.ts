import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {createOrderStatusHandler} from "./handler.ts";
Deno.serve(createOrderStatusHandler({env:key=>Deno.env.get(key),client:createClient,now:Date.now}));
