// A locally cached formal Auth account is never a workspace admission.
export type AdminWalletAdmission={actor:string;address:string;fast?:boolean;walletOnly?:boolean;sessionKey?:string;sessionAal?:"aal1"|"aal2"};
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

export function adminWalletLoginError(body:unknown):string{
 if(body&&typeof body==="object"&&(body as Record<string,unknown>).success===false&&(body as Record<string,unknown>).error==="MFA_CODE_REJECTED")
  return "钱包身份验证已通过，但六位验证码未通过。请确认验证器条目和手机自动时间，等待新验证码后重新连接。";
 return "安全登录未完成。请确认钱包连接及验证码，30秒后重新连接。";
}
