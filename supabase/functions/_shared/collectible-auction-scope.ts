// Shared syntactic binding only: this is not wallet, ownership, custody or
// payment authorization. All independent server collection/getter checks remain.
export const collectibleAuctionActions=["save-draft","check-draft","submit-listing"] as const;
export function collectibleAuctionScope(action:unknown,network:unknown,asset:unknown):string|null{
 if(network!==-239||typeof action!=="string"||!collectibleAuctionActions.some(x=>x===action)||!asset||typeof asset!=="object"||Array.isArray(asset))return null;
 const a=asset as Record<string,unknown>;
 const raw=(v:unknown)=>typeof v==="string"&&/^0:[0-9a-f]{64}$/.test(v);
 if(!(a.asset_type==="username"||a.asset_type==="phone_number"||a.asset_type==="gift")||!raw(a.nft_address)||!raw(a.collection_address)||typeof a.item_index!=="string"||!/^(0|[1-9][0-9]{0,77})$/.test(a.item_index)||BigInt(a.item_index)>=(1n<<256n))return null;
 // Native gifts, channels, groups and bots must not be substituted into
 // the chain adapter. This key contains no mutable title or UI display text.
 return JSON.stringify([network,a.asset_type,a.collection_address,a.nft_address,a.item_index,action]);
}
