// Source only. No deployment or activation in this change. An independent
// target approval must configure the two limited logins, reviewed rights and
// exact origins/secrets before enabling this function.
import pg from "npm:pg@8.23.1";
import {composeOfficialAdmin,composeOfficialVerifier} from "../_shared/w04-official-server-composition.ts";
import {buildOfficialUploadService} from "../_shared/w04-official-upload-service.mjs";
const handler=buildOfficialUploadService({read:(key:string)=>Deno.env.get(key),Pool:pg.Pool,composeAdmin:composeOfficialAdmin,composeVerifier:composeOfficialVerifier});
Deno.serve(handler);
