/** Wells the scientist leaves out of the calculation: picking them on the plate, saving them with a reason, and undoing it. */
import {usable,type WellRow} from './plateCheck'
import {wellsInRectangle} from './plateLayout'
import {sampleKey} from './plotData'
import {wellRanges} from './replicateReading'

/** measurement id -> the reason it was excluded for. */
export type Exclusions=Record<string,string>
export type WellMeasurement={id:string;well:string;plate?:string|null}
/** `note` stands in the audit trail, `message` on screen. */
export type ExclusionChange={exclusions:Exclusions;note:string;message:string}

export const NO_CT='No Ct'
const NAMED=12
/** One name per well, however many genes it holds. The same well on two plates is two wells. */
function namesOf(wells:WellMeasurement[]):string[] {
 const several=new Set(wells.map(({plate})=>plate??'')).size>1
 return [...new Set(wells.map(({well,plate})=>several&&plate?`${plate} ${well}`:well))]
}
export const countText=(wells:WellMeasurement[])=>{const count=namesOf(wells).length;return `${count} well${count===1?'':'s'}`}
const shortList=(names:string[])=>names.length>NAMED?`${names.slice(0,NAMED).join(', ')} and ${names.length-NAMED} more`:names.join(', ')

export function excludeWells(saved:Exclusions,wells:WellMeasurement[],reason:string):ExclusionChange {
 const why=reason.trim(),names=namesOf(wells)
 return {exclusions:{...saved,...Object.fromEntries(wells.map(({id})=>[id,why]))},note:`Excluded ${countText(wells)} (${names.join(', ')}): ${why}`,
  message:`${countText(wells)} excluded: ${shortList(names)}. The measurements are kept, and you can include them again in step 1, Check samples.`}
}
export function includeWells(saved:Exclusions,wells:WellMeasurement[]):ExclusionChange {
 const ids=new Set(wells.map(({id})=>id)),names=namesOf(wells)
 return {exclusions:Object.fromEntries(Object.entries(saved).filter(([id])=>!ids.has(id))),note:`Included ${countText(wells)} again (${names.join(', ')}).`,
  message:`${countText(wells)} included again: ${shortList(names)}.`}
}

/** Controls and wells without a name are never part of the calculation; what the instrument left out cannot be brought back here. */
export const canPick=(row:WellRow,saved:Exclusions)=>row.role==='sample'&&(!row.excluded||Object.hasOwn(saved,row.id))
/** The wells of one gene without a Ct that can be used, in the cultures with these keys; also those that only the instrument left out. */
export const emptyWells=(rows:WellRow[],cultures:string[],assay:string):WellRow[]=>
 rows.filter(row=>row.role==='sample'&&row.assay===assay&&!usable(row)&&(!row.excluded||row.omitted)&&cultures.includes(sampleKey(row.run,row.sample)))
/** Only a missing Ct speaks for itself; why a well with a Ct is left out is for the scientist to say. */
export const suggestedReason=(rows:WellRow[])=>rows.length>0&&rows.every(row=>!row.detected)?NO_CT:''

/** A drag starts from what was picked before it, so that dragging back gives up wells again. */
export type Drag={anchor:string;before:string[];add:boolean}
export const startDrag=(picked:string[],well:string):Drag=>({anchor:well,before:picked,add:!picked.includes(well)})
export function dragged({anchor,before,add}:Drag,to:string,pickable:ReadonlySet<string>):string[] {
 const covered=wellsInRectangle(anchor,to).filter(well=>pickable.has(well))
 return add?[...new Set([...before,...covered])]:before.filter(well=>!covered.includes(well))
}

/** The saved exclusions with what is typed but not saved yet; an empty text includes the well again. */
export const withEdits=(saved:Exclusions,edits:Exclusions|null):Exclusions=>
 Object.fromEntries(Object.entries({...saved,...edits}).filter(([,reason])=>reason.trim()))

export type ExcludedGroup={key:string;title:string;wells:string;reason:string;rows:WellRow[]}
/** The excluded wells per culture, gene and reason. */
export function excludedGroups(rows:WellRow[],saved:Exclusions,nameOf:(row:WellRow)=>string):ExcludedGroup[] {
 const groups=rows.filter(row=>row.role==='sample'&&Object.hasOwn(saved,row.id)).reduce((found,row)=>{
  const key=JSON.stringify([sampleKey(row.run,row.sample),row.plate,row.assay,saved[row.id]])
  return found.set(key,[...(found.get(key)??[]),row])
 },new Map<string,WellRow[]>())
 const several=new Set([...groups.values()].map(([row])=>row.plate)).size>1
 return [...groups].map(([key,members])=>({key,title:`${nameOf(members[0])}: ${members[0].assay}${several&&members[0].plate?` (${members[0].plate})`:''}`,wells:wellRanges(namesOf(members)),reason:saved[members[0].id],rows:members}))
  .sort((a,b)=>a.title.localeCompare(b.title,undefined,{numeric:true,sensitivity:'base'}))
}
