import type {Product} from "../types/product.ts"

// Only public presentation fields are needed for existing gift media.
export type GiftProduct = Pick<Product,"id"|"type"|"title"|"imageUrl"|"productMetadata"> &
  Partial<Pick<Product,"deliveryMode">>

// Only the trusted catalogue adapter can supply this presentation. Never guess
// a slug, a serial, an owner or a licence from user-entered metadata.
export type GiftTrait={name:string;rarity?:number}
export type GiftView={
  id:string;version:number;title:string;serial:string
  // Only a trusted ownership check for this item, version and owner may supply this flag.
  ownershipVerified?:boolean
  owner?:string;model?:GiftTrait;backdrop?:GiftTrait;symbol?:GiftTrait
  issued?:number;total?:number;soldAt?:number
  icon?:string;poster?:string
}
// Both card and detail prefer the existing image. Try a distinct poster only once.
export function retryGiftPoster(img:HTMLImageElement,poster?:string){
  if(!poster||img.getAttribute("src")===poster)return false
  img.src=poster
  return true
}
export function matchingGift(g:GiftView|undefined,id:string,title:string,version?:number){
  if(g&&g.id===id&&g.title===title&&title.match(/#(\d+)$/)?.[1]===g.serial&&
    (version===undefined||g.version===version))return g
}
