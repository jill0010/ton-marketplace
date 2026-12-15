type PublishedLanguagePack<L extends string>={language:L;entries:Record<string,string>};
// Identical server snapshots must not invalidate the translator or consumers.
export function retainUnchangedLanguagePack<L extends string>(previous:PublishedLanguagePack<L>|null,next:PublishedLanguagePack<L>):PublishedLanguagePack<L>{
 if(previous===null||previous.language!==next.language)return next;
 const keys=Object.keys(next.entries);
 if(Object.keys(previous.entries).length!==keys.length)return next;
 return keys.every(key=>Object.prototype.hasOwnProperty.call(previous.entries,key)&&previous.entries[key]===next.entries[key])?previous:next;
}
