// Verify actual Web Locks release before a single subsequent ifAvailable attempt.
// No retry of the mutation, no bypass, and a stuck lock fails the fixture.
export async function requireReleasedLock(){
 const name="freegment-admin-auth-mutation-v1",deadline=performance.now()+3000;
 for(;;){
  const state=await navigator.locks.query();
  const held=state.held.filter(x=>x.name===name).length,pending=state.pending.filter(x=>x.name===name).length;
  if(!held&&!pending)return;
  if(performance.now()>=deadline)throw Error("Admin lock still held or pending after completion: "+held+"/"+pending);
  await new Promise(resolve=>setTimeout(resolve,25));
 }
}
