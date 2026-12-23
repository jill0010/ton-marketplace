import type {StorefrontRead} from "../../../src/lib/unified-storefront.ts"
import {manualHistory} from "./w08-manual-history.ts"
// Internal DEV adapter. One leased, read-only PostgreSQL snapshot per request.
// No DB credentials, HTTP route, session input or client-provided providers.
import { readStorefront } from "./w08-storefront-read.ts"

type Dependencies=Parameters<typeof readStorefront>[1]
type Connection={
  query:(sql:string,args:readonly unknown[])=>Promise<{rows:readonly {item:unknown}[]}>
  release:(discard:boolean)=>void
}
type Source={
  acquire:()=>Promise<Connection>
  // Bind all database readers to the same connection. Auth must independently
  // recheck the current principal even when the data snapshot stays unchanged.
  bind:(query:Dependencies["query"])=>Promise<Omit<Dependencies,"query">>
}

export async function readSnapshot(request:unknown,source:Source){
  const hold={action:"hold"} as const
  let connection:Connection|undefined
  let open=false,discard=true
  try {
    const db=connection=await source.acquire()
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",[])
    open=true
    const query:Dependencies["query"]=async (sql,params)=>{
      if(!open) throw Error("Expired snapshot")
      return (await db.query(sql,params)).rows
    }
    const result=await readStorefront(request,{...await source.bind(query),query})
    // No write is expected. End successful and rejected reads identically.
    open=false
    await db.query("ROLLBACK",[])
    discard=false
    return result
  } catch {
    if(open && connection){
      open=false
      try { await connection.query("ROLLBACK",[]) } catch { /* discard the lease */ }
    }
    return hold
  } finally {
    connection?.release(discard)
  }
}

// Trusted host only. Scope the source to the current principal and replace
// this reader on session change. A browser receives only the public result.
// Both histories share the same read-only transaction, never a wallet resolver.
export function createStorefrontReader(source:{
  acquire:Source["acquire"]
  bind:(query:Dependencies["query"])=>Promise<Omit<Dependencies,"query"|"legacyOrders">>
}):StorefrontRead{
  return request=>readSnapshot(request,{
    acquire:()=>source.acquire(),
    bind:async query=>({...await source.bind(query),legacyOrders:manualHistory(query)})
  })
}
