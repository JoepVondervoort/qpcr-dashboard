import type {ReplicateSplit} from './types'

const plural=(count:number,word:string)=>`${count} ${word}${count===1?'':'s'}`
export const reading=(split:ReplicateSplit)=>split.edited?`${plural(split.cultures,'culture')} · edited well by well`:`${split.cultures} cultures × ${plural(split.wells_per_culture,'qPCR well')}`
/** Ways to divide a name's wells into two or more equal cultures. */
export const wellChoices=(wellsPerGene:number)=>Array.from({length:Math.floor(wellsPerGene/2)},(_,index)=>index+1).filter(size=>wellsPerGene%size===0)
/** The same reading of every condition is said once. */
export function readings(splits:ReplicateSplit[]):{text:string;samples:string[]}[] {
 const found=new Map<string,string[]>()
 for(const split of splits)found.set(reading(split),[...(found.get(reading(split))??[]),split.sample])
 return [...found].map(([text,samples])=>({text,samples}))
}
