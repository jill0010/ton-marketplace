export function v4AdminChange(operation:unknown,expected:unknown,next:unknown){
 if(typeof expected!=="number"||typeof next!=="number"||!Number.isSafeInteger(expected)||!Number.isSafeInteger(next)||expected===next)throw Error("Invalid control change");
 if(operation==="purchase"||operation==="intake"){
  if(![0,1].includes(expected)||![0,1].includes(next))throw Error("Invalid pause state");
  return {target:operation==="purchase"?"marketplace":"escrow",opcode:operation==="purchase"?0x71b0020B:0x71b00407,bits:1,expected,next};
 }
 if(operation==="fee"&&expected>=0&&expected<=500&&next>=0&&next<=500)return {target:"marketplace",opcode:0x71b00206,bits:16,expected,next};
 throw Error("Unsupported control change");
}
