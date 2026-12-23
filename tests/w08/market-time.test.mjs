import test from "node:test"
import assert from "node:assert/strict"
import {remainingSeconds,timeParts,timeText,validEnd,visibleSeconds} from "../../src/lib/market-time.ts"
import {clockFor,createMarketClock} from "../../src/lib/market-clock.ts"

test("use only valid epoch seconds and floor the non-negative difference",()=>{
  for(const end of [0,null,undefined,-1,NaN,Infinity,123.5,"123",1797933600000]){
    assert.equal(validEnd(end),false)
    assert.equal(remainingSeconds(end,100),0)
  }
  assert.equal(remainingSeconds(201,100.5),100)
  assert.equal(remainingSeconds(201,202),0)
  assert.equal(remainingSeconds(201,NaN),0)
  assert.deepEqual(timeParts(86400),[1,0,0,0])
  assert.deepEqual(timeParts(86399),[0,23,59,59])
  assert.deepEqual(timeParts(3599),[0,0,59,59])
})

test("short and tiny labels change at consecutive-unit boundaries",()=>{
  for(const [s,short,tiny] of [
    [259500,"3 days 0 hours","3 days"],[90001,"1 day 1 hour","1 day"],
    [86400,"1 day 0 hours","1 day"],[86399,"23 hours 59 minutes","23 hours"],
    [7200,"2 hours 0 minutes","2 hours"],[3661,"1 hour 1 minute","1 hour"],
    [3600,"1 hour 0 minutes","1 hour"],[3599,"59 minutes","59 minutes"],
    [570,"9 minutes","9 minutes"],[60,"1 minute","1 minute"],
    [59,"59 seconds","59 seconds"],[25,"25 seconds","25 seconds"],[1,"1 second","1 second"]
  ]){
    assert.equal(timeText(visibleSeconds(s),"en"),short)
    assert.equal(timeText(visibleSeconds(s,true),"en",true),tiny)
  }
  assert.equal(visibleSeconds(0),0)
})

test("stable display buckets keep all eight languages and both formats in sync",()=>{
  for(const lang of ["en","zh","zh-TW","ja","ru","ar","fr","es"]){
    for(const tiny of [false,true]){
      for(const n of [1,2,59,60,61,119,3599,3600,3659,7201,86399,86400,86500,182345]){
        assert.equal(timeText(n,lang,tiny),timeText(visibleSeconds(n,tiny),lang,tiny))
      }
    }
  }
  assert.equal(visibleSeconds(60),visibleSeconds(119))
  assert.equal(visibleSeconds(86400),visibleSeconds(89999))
  assert.equal(visibleSeconds(86400,true),visibleSeconds(172799,true))
  assert.notEqual(visibleSeconds(59),visibleSeconds(60))
})

test("one foreground scheduler, no catch-up ticks or reset on remount",t=>{
  const pending=new Map()
  let serial=0,ms=0,calls=0
  t.mock.method(performance,"now",()=>ms)
  globalThis.document=Object.assign(new EventTarget(),{hidden:false})
  globalThis.window=Object.assign(new EventTarget(),{
    setTimeout(fn,delay){pending.set(++serial,{fn,delay});return serial},
    clearTimeout(key){pending.delete(key)}
  })
  t.after(()=>{delete globalThis.window;delete globalThis.document})
  const snapshot={now:1000}
  const clock=clockFor(snapshot)
  const dispose=Array.from({length:100},()=>clock.subscribe(()=>{calls++}))
  assert.equal(pending.size,1)
  assert.equal(clockFor(snapshot),clock)
  ms=1210
  pending.get(serial).fn()
  assert.equal(clock.sample(),1001)
  assert.equal(pending.get(serial).delay,790)
  document.hidden=true
  document.dispatchEvent(new Event("visibilitychange"))
  assert.equal(pending.size,0)
  const before=calls
  ms=738900
  document.hidden=false
  document.dispatchEvent(new Event("visibilitychange"))
  assert.equal(calls-before,100)
  assert.equal(clock.sample(),1738)
  assert.equal(pending.size,1)
  dispose.forEach(stop=>stop())
  assert.equal(pending.size,0)
  ms=740000
  assert.equal(clockFor(snapshot).sample(),1740)
  assert.equal(clockFor({now:1800}).sample(),1800)
  assert.equal(createMarketClock(2000).sample(),2000)
})
