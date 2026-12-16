// Emit an atomic, reviewed production installation candidate; never execute SQL here.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
const dir=fileURLToPath(new URL("../supabase/operations/",import.meta.url));
const names=["admin","admin-controls","admin-appeals","admin-reputation","admin-trade","admin-execution","admin-arbitration","admin-agreements","admin-timeout","admin-v2-payment","admin-v2-resolution","admin-v2-observer","admin-unified-root"];
const blocks=names.map(name=>{
 const s=readFileSync(join(dir,"v4-offchain-"+name+".sql"),"utf8").trim();
 if(!/^begin;\s/i.test(s)||!/\scommit;$/i.test(s))throw Error("Transaction wrapper missing: "+name);
 return "-- "+name+"\n"+s.replace(/^begin;\s*/i,"").replace(/\s*commit;$/i,"");
});
process.stdout.write(`begin;
do $pre$ begin
 if to_regnamespace('v4_channel_admin_private') is not null then raise exception 'Channel admin already exists: use reviewed upgrade, not fresh installer';end if;
 if to_regprocedure('public.v4_ops_legacy_root_access(boolean)') is null then raise exception 'Unified root admission missing';end if;
 if to_regclass('private.v4_offchain_group_trade_policy') is null then raise exception 'Group compatibility missing';end if;
 if (select enabled from private.v4_offchain_group_trade_policy where singleton) then raise exception 'Close group intake before integration';end if;
end $pre$;
lock table public.v4_offchain_channels,public.v4_offchain_orders,public.v4_offchain_delivery in share row exclusive mode;
do $pre$ begin
 if exists(select 1 from public.v4_offchain_orders where state not in ('settled','refunded','cancelled','expired','invalidated','split_settled')) or exists(select 1 from public.v4_offchain_delivery where state not in ('settled','refunded','split_settled')) then raise exception 'Active channel orders: reconcile before install';end if;
end $pre$;
`+blocks.join("\n\n")+"\ncommit;\n");
