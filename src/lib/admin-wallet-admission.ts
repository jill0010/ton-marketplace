// A locally cached formal Auth account is never a workspace admission.
export type AdminWalletAdmission={actor:string;address:string;fast?:boolean};
export function matchesAdminWalletProof(status:unknown,wallet:{address:string;chain:string}|null|undefined):boolean{
 if(!status||typeof status!=="object"||!wallet||wallet.chain!=="-239")return false;
 const s=status as Record<string,unknown>;
 return s.success===true&&s.verified===true&&s.network==="-239"&&typeof s.address==="string"&&/^0:[a-f0-9]{64}$/.test(s.address)&&s.address===wallet.address;
}
export function adminEntryMode(input:{formalActor:string|null;recoveryRequested:boolean;verifiedWallet:boolean}):"wallet"|"recovery"|"workspace"{
 if(!input.formalActor)return "wallet";
 if(input.verifiedWallet)return "workspace";
 return input.recoveryRequested?"recovery":"wallet";
}
