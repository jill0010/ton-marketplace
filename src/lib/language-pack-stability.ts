type PublishedLanguagePack<L extends string>={language:L;entries:Record<string,string>};
// Identical server snapshots must not invalidate the translator or consumers.
export function retainUnchangedLanguagePack<L extends string>(previous:PublishedLanguagePack<L>|null,next:PublishedLanguagePack<L>):PublishedLanguagePack<L>{
 if(previous===null||previous.language!==next.language)return next;
 const keys=Object.keys(next.entries);
 if(Object.keys(previous.entries).length!==keys.length)return next;
 return keys.every(key=>Object.prototype.hasOwnProperty.call(previous.entries,key)&&previous.entries[key]===next.entries[key])?previous:next;
}

// Published layout polling must not invalidate consumers for identical settings.
export function retainUnchangedPublicLayout<T extends {density:string;header:readonly string[];footer:readonly string[];brand_line:boolean}>(previous:T,next:T):T{
 const equal=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((v,i)=>v===b[i]);
 return previous.density===next.density&&previous.brand_line===next.brand_line&&equal(previous.header,next.header)&&equal(previous.footer,next.footer)?previous:next;
}
