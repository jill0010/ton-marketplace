import {normalizeListingUsername,uniqueUsernameListing} from "../../src/lib/username-listing-link.ts"
import type {Listing} from "../../src/lib/unified-storefront.ts"
// Fragment paths keep file:// navigation offline. No production fallback.
import { kinds, type Kind } from "../../src/lib/unified-storefront.ts"

export const categories=["all",...kinds] as const
export type Category="all"|Kind
const aliases:Record<string,Category>={number:"phone_number",supergroup:"group"}
export function route(hash:string,items:readonly Listing[]=[]){
  const [path,search=""]=hash.replace(/^#/,"").split("?")
  const params=new URLSearchParams(search)
  const key=params.get("category")??"all"
  const category=Object.hasOwn(aliases,key)?aliases[key]:categories.find(v=>v===key)??"all"
  if(!path || path==="/" || path==="/catalog" || path==="/favorites"){
    return {page:path==="/favorites"?"favorites":path==="/catalog"||params.has("category")?"catalog":"home",
      category,id:""} as const
  }
  // Reuse the marketplace's exact unique username match. A title collision
  // or stale listing cannot silently switch a deep link to another asset.
  const handle=/^\/username\/(@?[A-Za-z0-9_]{1,32})$/.exec(path)
  if(handle){
    const slug=normalizeListingUsername(handle[1])
    const matches=items.filter(p=>p.kind==="username"&&p.state==="listed")
      .map(p=>({id:p.productId,name:p.title}))
    const key=slug && uniqueUsernameListing(matches,slug)
    if(key)return {page:"product",category,id:key} as const
  }
  if(path==="/orders")return {page:"orders",category,id:""} as const
  const m=/^\/(product|confirm|orders)\/([A-Za-z0-9_-]{1,96})$/.exec(path)
  if(m)return {page:m[1]==="orders"?"order":m[1]==="product"?"product":"confirm",category,id:m[2]} as const
  return {page:"missing",category,id:""} as const
}
