// General worker cleanup. The caller supplies termination; tests use inert objects.
// Fail closed on cleanup failure, preserving the original error and trying every worker.
export async function withWorkerCleanup(workers, run, terminate){
 let result,failed=false,original;
 try{result=await run()}catch(e){failed=true;original=e}
 const errors=[];
 for(const w of workers){
  const child=w.child;
  if(child.exitCode!==null||child.signalCode!==null||!child.pid)continue;
  try{await terminate(child.pid)}catch(e){if(e?.code!=="ESRCH")errors.push(e)}
 }
 if(failed&&errors.length)throw new AggregateError([original,...errors],"Operation and worker cleanup failed",{cause:original});
 if(failed)throw original;
 if(errors.length)throw new AggregateError(errors,"Worker cleanup failed");
 return result;
}
