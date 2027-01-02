const SEPARATOR=/[_\-\s]/
const MIN_PREFIX=4
/** "Drug 50 " before "nM" and "uM": the number belongs to the dose, not to the shared part. */
const ENDS_IN_NUMBER=/\d+(?:[.,]\d+)*[_\-\s]$/,STARTS_WITH_UNIT=/^(?:pM|nM|[uµμ]M|mM|M)(?![a-z0-9])/i

/** Longest common prefix ending at a separator, so a shared label like "LAD081_HDFn_" can be shown once. */
export function sharedPrefix(names:string[]):string {
 const unique=[...new Set(names)]
 if(unique.length<2)return ''
 let prefix=unique.reduce((common,name)=>{let i=0;while(i<common.length&&common[i]===name[i])i++;return common.slice(0,i)})
 while(prefix&&!SEPARATOR.test(prefix.at(-1)!))prefix=prefix.slice(0,-1)
 if(ENDS_IN_NUMBER.test(prefix)&&unique.some(name=>STARTS_WITH_UNIT.test(name.slice(prefix.length))))prefix=prefix.replace(ENDS_IN_NUMBER,'')
 return prefix.length>=MIN_PREFIX&&unique.every(name=>name.length>prefix.length)?prefix:''
}

/** The name without the shared start, which a separately recorded cell line may stand before. */
export function withoutPrefix(name:string,prefix:string):string {
 if(!prefix)return name
 return name.startsWith(prefix)?name.slice(prefix.length):name.replace(` · ${prefix}`,' · ')
}
