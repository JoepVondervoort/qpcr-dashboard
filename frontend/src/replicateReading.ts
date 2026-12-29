import type {RawRecord,ReplicateSplit} from './types'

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

/** How one culture's wells lie on the plate. */
export const arrangement=([rows,columns]:[number,number])=>rows===1?`${columns} next to each other`:columns===1?`${rows} below each other`:`${rows} × ${columns} block`

const place=(well:string)=>({row:well.charCodeAt(0),column:Number(well.slice(1))})
const inReadingOrder=(a:string,b:string)=>place(a).row-place(b).row||place(a).column-place(b).column
/** "A1–B2" for a full block of wells, otherwise every well. */
export function wellRanges(wells:string[]):string {
 const sorted=[...wells].sort(inReadingOrder),first=sorted[0],last=sorted[sorted.length-1]
 if(sorted.length<2)return first??''
 const from=place(first),to=place(last),size=(to.row-from.row+1)*(to.column-from.column+1)
 const block=size===sorted.length&&sorted.every(well=>{const {row,column}=place(well);return row>=from.row&&row<=to.row&&column>=from.column&&column<=to.column})
 return block?`${first}–${last}`:sorted.join(', ')
}

/** The wells of each culture of a split name, so that the reading can be compared with the pipetting scheme. */
export function cultureWells(split:ReplicateSplit,records:Pick<RawRecord,'run_id'|'plate'|'well'|'assay'>[]):{name:string;wells:string}[] {
 const genes=new Map<string,string[]>()
 for(const record of records)if(record.run_id===split.run_id&&(record.plate??null)===split.plate&&Object.hasOwn(split.wells,record.well)&&record.assay!=='Unassigned assay')genes.set(record.assay,[...(genes.get(record.assay)??[]),record.well])
 const names=[...new Set(Object.values(split.wells))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
 return names.map(name=>{
  const ranges=[...genes].map(([gene,wells])=>({gene,range:wellRanges([...new Set(wells)].filter(well=>split.wells[well]===name))})).filter(({range})=>range)
  const same=new Set(ranges.map(({range})=>range)).size===1
  return {name,wells:same?ranges[0].range:ranges.map(({gene,range})=>`${gene} ${range}`).join(' · ')}
 })
}

export type SplitChange={run_id:string;plate:string|null;samples:string[];wells_per_culture:number;shape?:[number,number]}
export const splitPlace=(split:ReplicateSplit)=>JSON.stringify([split.run_id,split.plate])
/** One change per plate: the server reads the wells of a plate together. */
export function splitChanges(splits:ReplicateSplit[],wells:number,shape?:[number,number]):SplitChange[] {
 const places=splits.reduce((map,split)=>map.set(splitPlace(split),[...(map.get(splitPlace(split))??[]),split]),new Map<string,ReplicateSplit[]>())
 return [...places.values()].map(group=>({run_id:group[0].run_id,plate:group[0].plate,samples:group.map(split=>split.sample),wells_per_culture:wells,...(shape?{shape}:{})}))
}
/** The reading in one phrase, with how the wells of a culture lie: "3 cultures × 4 qPCR wells (2 × 2 block)". */
export function readingSummary(splits:ReplicateSplit[]):string {
 const phrases=splits.map(split=>split.edited||split.wells_per_culture<2?reading(split):`${reading(split)} (${arrangement(split.shape)})`)
 return [...new Set(phrases)].join('; ')
}
