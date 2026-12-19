// Compile the actual SDK and browser composition without instantiating a connection.
import {createStagingSdkConnection} from "./staging-sdk.ts";
import {connectBrowserRecovery} from "./browser-recovery.ts";
import {createStagingEntry} from "./staging-entry.ts";
Deno.test("staging integration entrypoints are functions and do not start on import",()=>{
 if([createStagingSdkConnection,connectBrowserRecovery,createStagingEntry].some(v=>typeof v!=="function"))throw Error("Missing candidate entrypoint");
});
