// W04-only client contract. The caller supplies the isolated native session
// and checks its continuity. No shared legacy client/fallback, no mutation retry.
export type OfficialProductKind="username"|"phone_number"|"gift"|"channel"|"group"|"bot";
type OfficialAdminAction="upload_products"|"read_listings"|"resolve_identifiers"|"check_access";
export type OfficialUploadItem={assetKey:string;kind:OfficialProductKind;identifier?:string;metadata:{description:string;price:{mode:"fixed_gram"|"anchored_usdt";amount:string}}};
type Invoker=(action:OfficialAdminAction,items:Record<string,unknown>[])=>Promise<unknown[]>;
export function createOfficialProductApi(invoke:Invoker){
 return {
  async checkAccess(){const rows=await invoke("check_access",[]);if(rows.length!==0)throw Error("FORBIDDEN")},
  resolveOfficialProductIdentifiers:(items:{kind:OfficialProductKind;identifier:string}[])=>invoke("resolve_identifiers",items),
  uploadOfficialProducts:(items:OfficialUploadItem[])=>invoke("upload_products",items),
  readOfficialListings:(assetKeys:string[])=>invoke("read_listings",assetKeys.map(assetKey=>({assetKey}))),
 };
}
export type OfficialProductApi=ReturnType<typeof createOfficialProductApi>;
