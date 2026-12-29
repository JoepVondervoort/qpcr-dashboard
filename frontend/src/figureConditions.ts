import {analysisGroup,categoryLabel,sampleAnnotation,seriesLabel,type Observation} from './plotData'
import {effectiveBaselines} from './resultNotes'
import {OWN_CONTROL,comparisonOrder,controlTitle,type Compared} from './comparisonOrder'
import type {AnalysisResult,SampleMetadata} from './types'

/** The control of one culture. name is always complete; label leaves out what the figure already shows. */
export type ControlName={name:string;label:string}
/** What a condition is in one run: a control, or compared with the control of this name. */
type Role={control:boolean;name:string}
export type FigureCategory=Compared&{key:string;time:number|null;unit:string;roles:Role[]}

const sameTime=(a:SampleMetadata,b:SampleMetadata)=>a.timepoint===b.timepoint&&a.time_unit===b.time_unit
const unique=(values:string[])=>[...new Set(values)]

/** Within one series the control is a time point; otherwise it is another condition. */
export function controlName(control:SampleMetadata,own:SampleMetadata):ControlName {
 if(control.timepoint==null){const name=categoryLabel(control);return {name,label:name}}
 const name=analysisGroup(control)
 return {name,label:control.series===own.series?categoryLabel(control):sameTime(control,own)?seriesLabel(control.series):name}
}

const sameNames=(a:string[],b:string[])=>a.length===b.length&&a.every(name=>b.includes(name))
/** The control samples that a sample's fold change was calculated with; none for a sample that was left out. */
function usedNames(result:AnalysisResult,sample:string):string[] {
 const row=result.samples.find(item=>item.sample===sample)
 return row?row.baseline_samples??effectiveBaselines(result):[]
}
/** The control that was chosen, also when this gene was not detected there and had to use a later time point. */
function chosenNames(result:AnalysisResult,sample:string):string[] {
 const used=usedNames(result,sample),condition=result.sample_groups?.[sample]
 if(!used.length)return used
 const group=result.baseline_groups?.find(item=>sameNames(item.effective_baseline_samples,used))
 return (condition?result.comparison_controls?.[condition]:undefined)??group?.baseline_samples??(sameNames(used,effectiveBaselines(result))?result.baseline_samples:undefined)??used
}

function describeControl(result:AnalysisResult,sample:string,names:string[]):Observation['control'] {
 if(!names.length)return undefined
 // A condition stays the control when some of its cultures are left out of 1×.
 const group=result.sample_groups?.[sample],isControl=names.includes(sample)||Boolean(group)&&names.some(name=>result.sample_groups?.[name]===group)
 const metadata=(name:string)=>sampleAnnotation(result.sample_instances??result.sample_metadata,result.run_id,name)
 const controls=names.map(name=>controlName(metadata(name),metadata(sample)))
 return {name:unique(controls.map(control=>control.name)).join(' + '),label:unique(controls.map(control=>control.label)).join(' + '),isControl}
}
/** What the fold change of this sample is relative to. */
export const sampleControl=(result:AnalysisResult,sample:string)=>describeControl(result,sample,usedNames(result,sample))
/** What this sample is compared with in general: for views of several genes, or of raw Ct. */
export const chosenControl=(result:AnalysisResult,sample:string)=>describeControl(result,sample,chosenNames(result,sample))

/** The conditions or time points of a figure, in the order in which they are drawn and listed. */
export function figureCategories(observations:Observation[]):FigureCategory[] {
 const all=unique(observations.map(o=>o.category)).map((key):FigureCategory=>{
  const own=observations.filter(o=>o.category===key),[first]=own
  // Runs in the order of the legend, so that these notes and n read the same way.
  const series=[...new Map(own.map(o=>[o.series,o.seriesLabel]))].sort((a,b)=>a[1].localeCompare(b[1],undefined,{numeric:true})).map(([name])=>own.filter(o=>o.series===name))
  const roles=series.flatMap((points):Role[]=>{const known=points.flatMap(o=>o.control?[o.control]:[]);return known.length?[{control:known.some(control=>control.isControl),name:known[0].name}]:[]})
  const isControl=roles.length>0&&roles.every(role=>role.control)
  return {key,label:first.categoryLabel,time:first.time,unit:first.unit,roles,isControl,control:(roles.find(role=>!role.control)??roles[0])?.name??''}
 })
 const timed=all.filter(category=>category.time!=null)
 return [...comparisonOrder(all.filter(category=>category.time==null)),...timed.sort((a,b)=>a.unit.localeCompare(b.unit)||a.time!-b.time!)]
}

/** What 1× means in this figure: one name when every condition has the same control, otherwise "own control". */
export function axisControl(observations:Observation[]):string {
 const known=observations.flatMap(o=>o.control?[o.control]:[]),compared=known.filter(control=>!control.isControl)
 const used=compared.length?compared:known,names=unique(used.map(control=>control.name)),labels=unique(used.map(control=>control.label))
 return labels.length>1&&names.length===1?names[0]:controlTitle(labels)
}

/** Which condition is compared with which control, for a figure whose axis can only say "own control". */
export function controlPairs(observations:Observation[]):string[] {
 if(axisControl(observations)!==OWN_CONTROL)return []
 const pairs=observations.filter(o=>o.control&&!o.control.isControl).map(o=>({label:o.time==null?o.categoryLabel:`${o.seriesLabel} · ${o.categoryLabel}`,control:o.control!.name,isControl:false}))
 return unique(comparisonOrder(pairs).map(pair=>`${pair.label} vs ${pair.control}`))
}

export const axisTitle=(kind:'ct'|'expression',observations:Observation[],log:boolean)=>kind==='ct'?'Ct (cycles)':`Fold change vs ${axisControl(observations)}${log?' (log₂ scale)':''}`

/** Under a condition: its number of cultures (per run when they differ) and what it is compared with. */
export function conditionNotes(category:Compared&{roles?:Role[]},counts:number[],{several,full}:{several:boolean;full:boolean}):string[] {
 const n=counts.length?counts:[0],same=new Set(n).size===1
 const against=category.roles?unique(category.roles.map(role=>role.control?'control':role.name)).join(' / '):category.control
 const comparison=!full?[]:category.isControl?['control']:several&&against?[`vs ${against}`]:[]
 return [`n = ${same?n[0]:n.join(' / ')}`,...comparison]
}
