// Fragment paths keep file:// navigation offline. No production fallback.
import { kinds, type Kind } from "../../src/lib/unified-storefront.ts"

export const categories=["all",...kinds] as const
export type Category="all"|Kind
const aliases:Record<string,Category>={number:"phone_number",supergroup:"group"}
export function route(hash:string){
  const [path,search=""]=hash.replace(/^#/,"").split("?")
  const params=new URLSearchParams(search)
  const key=params.get("category")??"all"
  const category=Object.hasOwn(aliases,key)?aliases[key]:categories.find(v=>v===key)??"all"
  if(!path || path==="/" || path==="/catalog" || path==="/favorites"){
    return {page:path==="/favorites"?"favorites":path==="/catalog"||params.has("category")?"catalog":"home",
      category,id:""} as const
  }
  if(path==="/orders")return {page:"orders",category,id:""} as const
  const m=/^\/(product|confirm|orders)\/([A-Za-z0-9_-]{1,96})$/.exec(path)
  if(m)return {page:m[1]==="orders"?"order":m[1]==="product"?"product":"confirm",category,id:m[2]} as const
  return {page:"missing",category,id:""} as const
}
