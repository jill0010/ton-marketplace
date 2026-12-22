// W04-only client contract. The caller supplies the isolated native session
// and checks its continuity. No shared legacy client/fallback, no mutation retry.
export type OfficialProductKind="username"|"phone_number"|"gift"|"channel"|"group"|"bot";
type OfficialAdminAction="upload_products"|"read_listings"|"resolve_identifiers"|"check_access"|"save_drafts"|"read_drafts"|"publish_listing"|"list_admin_products"|"change_published_listing";
export type OfficialUploadItem={assetKey:string;kind:OfficialProductKind;identifier?:string;metadata:{description:string;price:{mode:"fixed_gram"|"anchored_usdt";amount:string}}};
export type OfficialDraftItem=OfficialUploadItem&{expectedVersion:number};
export type OfficialVersionToken={assetKey:string;expectedVersion:number};
export type OfficialListingChange=OfficialVersionToken&({operation:"delist"|"renew"|"relist"}|{operation:"reprice";price:OfficialUploadItem["metadata"]["price"]});
export type OfficialManagementRow={assetKey:string;kind:OfficialProductKind;productId:string|null;version:number;state:"draft"|"held"|"listed"|"unavailable"|"delisted";name:string|null;description:string|null;priceMode:"fixed_gram"|"anchored_usdt"|null;priceUnits:string|null;productMetadata:Record<string,unknown>;checkoutEnabled:false};
export type OfficialManagementOperation="save"|"publish"|"reprice"|"delist"|"renew"|"relist";
// Display affordances only, never proof or authorization. Server remains
// authoritative for all state, version, legal rights and inventory checks.
export function officialManagementOperations(row:Pick<OfficialManagementRow,"kind"|"state">):OfficialManagementOperation[]{
 if(row.kind==="bot")return [];
 if(row.state==="draft")return ["save","publish"];
 if(row.state==="listed"||row.state==="unavailable")return ["reprice","delist","renew"];
 if(row.state==="delisted")return ["renew","relist"];
 return [];
}
export type OfficialManagementPage={items:OfficialManagementRow[];nextCursor:string|null};
type Invoker=(action:OfficialAdminAction,items:Record<string,unknown>[])=>Promise<unknown[]>;
export function createOfficialProductApi(invoke:Invoker){
 return {
  async checkAccess(){const rows=await invoke("check_access",[]);if(rows.length!==0)throw Error("FORBIDDEN")},
  resolveOfficialProductIdentifiers:(items:{kind:OfficialProductKind;identifier:string}[])=>invoke("resolve_identifiers",items),
  uploadOfficialProducts:(items:OfficialUploadItem[])=>invoke("upload_products",items),
  saveOfficialDrafts:(items:OfficialDraftItem[])=>invoke("save_drafts",items),
  readOfficialDrafts:(assetKeys:string[])=>invoke("read_drafts",assetKeys.map(assetKey=>({assetKey}))),
  publishOfficialDrafts:(items:OfficialVersionToken[])=>invoke("publish_listing",items),
  async listOfficialProducts(afterKey:string|null,pageSize=25):Promise<OfficialManagementPage>{
   const result=await invoke("list_admin_products",[{afterKey,pageSize}]);
   const page=result[0] as OfficialManagementPage|undefined;
   if(result.length!==1||!page||!Array.isArray(page.items)||(page.nextCursor!==null&&typeof page.nextCursor!=="string")||
      page.items.some(r=>!r||typeof r.assetKey!=="string"||!Number.isSafeInteger(r.version)||r.checkoutEnabled!==false))throw Error("OPERATION_UNAVAILABLE_HOLD");
   return page;
  },
  changePublishedListing:(item:OfficialListingChange)=>invoke("change_published_listing",[item]),
  readOfficialListings:(assetKeys:string[])=>invoke("read_listings",assetKeys.map(assetKey=>({assetKey}))),
 };
}
export type OfficialProductApi=ReturnType<typeof createOfficialProductApi>;
