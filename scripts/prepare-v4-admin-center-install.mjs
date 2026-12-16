// Generates reviewable SQL only. No database connection, credential or deployment.
import {readFileSync} from "node:fs";
const root=new URL("../supabase/operations/",import.meta.url);
const files=["v4-admin-center.sql","v4-admin-center-sources.sql","v4-admin-center-business-bots.sql","v4-admin-center-language.sql","v4-admin-center-layout.sql","v4-admin-center-translation-bots.sql","v4-admin-center-workspace.sql","v4-admin-center-formal-mfa.sql","v4-admin-center-session-ux.sql","v4-admin-center-bot-identity.sql","v4-admin-center-customer-dispatch.sql","v4-admin-center-customer-poll.sql","v4-admin-center-customer-language.sql","v4-admin-center-public-lookup.sql"];
const preflight=readFileSync(new URL("v4-admin-center-preflight.sql",root),"utf8").trim().replace(/;\s*$/,"");
const body=files.map(file=>{
 const sql=readFileSync(new URL(file,root),"utf8").trim();
 if(!sql.startsWith("BEGIN;")||!sql.endsWith("COMMIT;"))throw Error("Unexpected transaction wrapper: "+file);
 const inner=sql.slice(6,-7).trim();
 if(/^\s*(BEGIN|COMMIT|ROLLBACK);\s*$/im.test(inner))throw Error("Nested transaction: "+file);
 return "-- "+file+"\n"+inner;
});
const guard="DO $install$ DECLARE readiness record; BEGIN SELECT * INTO readiness FROM ("+preflight+") q; IF readiness.ready_for_fresh_admin_schema IS DISTINCT FROM true THEN RAISE EXCEPTION 'ADMIN_INSTALL_BLOCKED: %',readiness.blockers; END IF; END $install$;";
process.stdout.write("BEGIN;\nSET LOCAL lock_timeout='5s';\n"+guard+"\n"+body.join("\n\n")+"\nCOMMIT;\n");
