/**
 * What was decided about samples, after those samples were renamed, moved or split again (backend: carry_over.py).
 * Controls and exclusions are saved by sample name, but a name can move to other wells, so they follow the wells they
 * were chosen for. What cannot be carried over without guessing is left open, so that the scientist is asked again.
 */
import type {AnalysisResult,RawRecord,SampleMetadata} from './types'
import type {ComparisonControls} from './comparisonControls'
import {analysisGroup} from './plotData'
import {findTime} from './timeTokens'

type Groups=Record<string,string>
export type Wells=Record<string,string[]>
/** A comparison as it was saved; without wells, samples are only known by name. */
export type SavedComparison={controls:ComparisonControls;groups:Groups;wells:Wells}

const natural=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'})
const unique=(names:string[])=>[...new Set(names)].sort(natural)
const labelled=(groups:Groups):Groups=>Object.fromEntries(Object.entries(groups).filter(([,label])=>label.trim()))

/** The wells of each named sample. The sheet keeps identifying a plate when other plates join its run. */
export function sampleWells(records:Pick<RawRecord,'run_id'|'sample'|'sheet'|'well'>[],run:string):Wells {
 const found=new Map<string,Set<string>>()
 for(const record of records)if(record.run_id===run&&record.sample!=='Unassigned sample')found.set(record.sample,(found.get(record.sample)??new Set()).add(`${record.sheet}!${record.well}`))
 return Object.fromEntries([...found].map(([sample,wells])=>[sample,[...wells].sort()]))
}

/** The backend's placeholder when names moved after a result that did not record its wells (carry_over.py). */
const wellsUnknown=(sample:string,before:Wells)=>Boolean(before[sample]?.length)&&before[sample].every(well=>well.startsWith('?!'))

/** The samples that hold this sample's wells now; exact when they hold no other wells of that time. */
export function followWells(sample:string,before:Wells,now:Wells):{names:string[];exact:boolean} {
 const own=new Set(before[sample]??[])
 if(!own.size)return Object.hasOwn(now,sample)?{names:[sample],exact:true}:{names:[],exact:false}
 const known=new Set(Object.values(before).flat())
 const names=unique(Object.keys(now).filter(name=>now[name].some(well=>own.has(well))))
 return {names,exact:names.length>0&&names.every(name=>now[name].every(well=>own.has(well)||!known.has(well)))}
}

function origins(sample:string,before:SavedComparison,now:Wells):string[] {
 if(!Object.keys(before.wells).length)return before.groups[sample]?[sample]:[]
 const own=new Set(now[sample]??[])
 return Object.keys(labelled(before.groups)).filter(old=>(before.wells[old]??[]).some(well=>own.has(well)))
}

/** The control samples as they are now; empty when that is unclear. A whole control condition stays whole. */
export function followControls(chosen:string[],before:SavedComparison,after:Groups,now:Wells):string[] {
 const saved=labelled(before.groups),current=labelled(after),labels=new Set(chosen.flatMap(name=>saved[name]??[]))
 const whole=Object.keys(saved).filter(name=>labels.has(saved[name]))
 if(whole.length!==chosen.length||!whole.every(name=>chosen.includes(name))){
  const followed=chosen.map(name=>Object.keys(before.wells).length?followWells(name,before.wells,now):{names:[name],exact:Object.hasOwn(current,name)})
  const names=unique(followed.flatMap(value=>value.names))
  return followed.every(value=>value.exact)&&names.every(name=>Object.hasOwn(current,name))?names:[]
 }
 const names=Object.keys(current)
 const moved=[...labels].map(label=>names.some(name=>current[name]===label)?[label]:unique(names.filter(name=>origins(name,before,now).some(old=>saved[old]===label)).map(name=>current[name])))
 return moved.every(found=>found.length===1)?unique(names.filter(name=>moved.some(([label])=>current[name]===label))):[]
}

/**
 * The control of each condition in after (sample -> condition, without excluded samples). A condition that still exists
 * keeps its own control; a new one takes over a control only when all its samples come from conditions that shared it.
 */
export function carriedControls(before:SavedComparison,after:Groups,now:Wells):ComparisonControls {
 const saved=labelled(before.groups),current=labelled(after)
 return Object.fromEntries(unique(Object.values(current)).flatMap(condition=>{
  const samples=Object.keys(current).filter(name=>current[name]===condition)
  const sources=before.controls[condition]?.length?[condition]:unique(samples.flatMap(name=>origins(name,before,now).map(old=>saved[old])))
  if(!sources.length||sources.some(source=>!before.controls[source]?.length))return []
  const options=new Map(sources.map(source=>followControls(before.controls[source],before,after,now)).map(names=>[JSON.stringify(names),names]))
  const [names]=[...options.values()]
  return options.size===1&&names.length?[[condition,names]]:[]
 }))
}

/** A condition divided into cell lines: the suggestion is a part of the control chosen for it before, so the choice still holds. */
function narrowed(condition:string,samples:string[],before:SavedComparison,after:Groups,now:Wells):boolean {
 const saved=labelled(before.groups),cultures=Object.keys(after).filter(name=>after[name]===condition)
 const choices=new Map(unique(cultures.flatMap(name=>origins(name,before,now).map(old=>saved[old]))).map(source=>[JSON.stringify(unique(before.controls[source]??[])),before.controls[source]??[]]))
 const [chosen]=[...choices.values()]
 return choices.size===1&&samples.length>0&&samples.every(name=>{const from=origins(name,before,now);return from.length>0&&from.every(old=>chosen.includes(old))})
}

/** The choices carried over. Suggestions are used only for samples that are new since, or within the earlier choice; what became unclear stays open. */
export function controlsNow(before:SavedComparison,after:Groups,now:Wells,suggested:ComparisonControls):ComparisonControls {
 const usable=Object.entries(suggested).filter(([condition,samples])=>narrowed(condition,samples,before,after,now)
  ||Object.keys(after).filter(name=>after[name]===condition).every(name=>!origins(name,before,now).length))
 return {...Object.fromEntries(usable),...carriedControls(before,after,now)}
}

/**
 * The exclusion reasons under the names the excluded wells have now. A sample with only some excluded wells stays out as
 * well, marked to be checked: an excluded culture must not return to the averages unnoticed.
 */
export function carriedExclusions(reasons:Record<string,string>,before:Wells,now:Wells):{exclusions:Record<string,string>;unclear:string[]} {
 const followed=Object.entries(reasons).map(([sample,reason])=>({sample,reason,...followWells(sample,before,now)}))
 return {
  exclusions:Object.fromEntries(followed.flatMap(({sample,reason,names,exact})=>wellsUnknown(sample,before)
   ?Object.hasOwn(now,sample)?[[sample,`${reason} (check: ${sample} may have other wells now)`]]:[]
   :names.map(name=>[name,exact?reason:`${reason} (check: only some of these wells were in ${sample})`]))),
  unclear:followed.filter(value=>!value.exact).map(value=>value.sample),
 }
}

const NAMES_A_CONDITION=['condition','series','timepoint','time_unit','concentration_nm','cell_line','confluency'] as const
/**
 * Conditions as last calculated, unless a sample's condition was corrected since. Earlier versions left the cell line and
 * confluency out of the name: such a name is made again, so that a new calculation keeps cell lines apart. So is a name with
 * a comma in its time, which they made in another way: an edited culture would otherwise leave its condition.
 */
export function currentGroups(saved:Pick<AnalysisResult,'sample_groups'|'sample_instances'>|null,annotations:Record<string,SampleMetadata>|undefined,run:string,suggested:Groups):Groups {
 return Object.fromEntries(Object.entries(suggested).map(([name,group])=>{
  const key=JSON.stringify([run,name]),then=saved?.sample_instances?.[key],current=annotations?.[key]
  const corrected=then&&current&&NAMES_A_CONDITION.some(field=>(then[field]??null)!==(current[field]??null))
  const label=saved?.sample_groups?.[name],outdated=label!==undefined&&then&&label!==group&&label===analysisGroup({...then,cell_line:null,confluency:null})
  return [name,corrected||outdated||(current&&findTime(current.condition)?.alone)?group:label??group]
 }))
}
