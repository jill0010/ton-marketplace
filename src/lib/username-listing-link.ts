// A readable username address identifies the unique current fixed-price listing.
export function normalizeListingUsername(value:string):string|null{
 const slug=value.replace(/^@/,"").toLowerCase();
 return /^[a-z0-9_]{1,32}$/.test(slug)?slug:null;
}
export function usernameNamePatterns(slug:string):string[]{
 const value=normalizeListingUsername(slug);
 if(!value||value!==slug)return [];
 const literal=value.replaceAll("_","\\_");
 return [literal,"@"+literal];
}
export function uniqueUsernameListing(rows:readonly {id:string;name:string}[],slug:string):string|null{
 const matches=new Set(rows.filter(r=>normalizeListingUsername(r.name)===slug).map(r=>r.id));
 return matches.size===1?[...matches][0]:null;
}
