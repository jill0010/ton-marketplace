// Phase-one candidate only. No installation, login or deployment authorized.
// The mounted path supports only the two W04 read actions; full upload,
// proof/review credentials and the write composition are not mounted.
import pg from "npm:pg@8.23.1";
import {composeOfficialAdmin} from "../_shared/w04-official-server-composition.ts";
import {buildOfficialReadOnlyService} from "../_shared/w04-official-upload-service.mjs";
const handler=buildOfficialReadOnlyService({read:(key:string)=>Deno.env.get(key),Pool:pg.Pool,composeAdmin:composeOfficialAdmin});
Deno.serve(handler);
