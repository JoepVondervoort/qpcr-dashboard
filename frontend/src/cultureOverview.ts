/** Cultures in words and in groups: their numbers, the design in one sentence, and each treatment beside its control. */
import type {SampleMetadata} from './types'
import {concentrationLabel,hasConcentration,inferConcentration} from './concentrations'
import {usedBy,type ComparisonControls,type ConditionRow} from './comparisonControls'
import {setupContext,treatmentLabel} from './setupSamples'
import {withoutPrefix} from './sampleNames'

const natural=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'})
/**
 * The replicate label of each culture of a condition; one without a label gets the lowest number still free. When two
 * cultures carry the same label, for example after joining two names, all are numbered again: a number names one culture.
 */
export function cultureNumbers(cultures:{key:string;replicate:string}[]):Map<string,string> {
 const ordered=[...cultures].sort((a,b)=>natural(a.key,b.key)),given=cultures.map(culture=>culture.replicate.trim()).filter(Boolean),taken=new Set(given)
 const labelled=(culture:{replicate:string})=>taken.size===given.length?culture.replicate.trim():''
 const free=Array.from({length:cultures.length+taken.size},(_,index)=>String(index+1)).filter(number=>taken.size<given.length||!taken.has(number))
 const open=ordered.filter(culture=>!labelled(culture)).map(culture=>culture.key)
 return new Map(cultures.map(culture=>[culture.key,labelled(culture)||free[open.indexOf(culture.key)]]))
}

const range=(values:number[])=>{const low=Math.min(...values),high=Math.max(...values);return low===high?String(low):`${low} to ${high}`}
const plural=(count:number|string,word:string)=>`${count} ${word}${String(count)==='1'?'':'s'}`

/** How the experiment was read: conditions, cultures per condition, qPCR wells per culture and gene. */
export function designSentence(cultures:number[],wells:number[]):string {
 if(!cultures.length||!wells.length)return ''
 const total=cultures.reduce((sum,count)=>sum+count,0),same=new Set(cultures).size===1,conditions=plural(cultures.length,'condition')
 const design=cultures.length===1?`${conditions} with ${plural(total,'culture')}`:same?`${conditions}, each with ${plural(cultures[0],'culture')}`:`${conditions} with ${range(cultures)} cultures each, ${total} in total`
 return `${design}. Each culture was measured in ${plural(range(wells),'qPCR well')} per gene.`
}

/** 'compared': treatments with their control. 'open': no control yet. 'unused': a control nothing is compared with. */
type BlockKind='compared'|'open'|'unused'|'excluded'|'all'
/** `samples`: the control cultures actually used, which can be fewer than the control conditions have. */
export type ComparisonBlock={kind:BlockKind;dose:number|null;conditions:ConditionRow[];controls:ConditionRow[];samples:string[]}
const sharedDose=(rows:ConditionRow[])=>{const doses=new Set(rows.map(row=>row.doses.length===1?row.doses[0]:null));return doses.size===1?[...doses][0]:null}
const single=(kind:BlockKind,conditions:ConditionRow[],controls:ConditionRow[]=[]):ComparisonBlock[]=>conditions.length+controls.length?[{kind,dose:null,conditions,controls,samples:[]}]:[]

/** Every condition appears: treatments beside the control that defines 1× for them, the rest in blocks of their own. */
export function comparisonBlocks(all:ConditionRow[],controls:ComparisonControls,excluded:string[]=[]):ComparisonBlock[] {
 const left=all.filter(row=>row.samples.every(name=>excluded.includes(name))),conditions=all.filter(row=>!left.includes(row))
 if(!Object.keys(controls).length)return [...single('all',conditions),...single('excluded',left)]
 const used=(row:ConditionRow)=>controls[row.condition]??[],definesItself=(row:ConditionRow)=>used(row).some(name=>row.samples.includes(name))
 const treated=conditions.filter(row=>used(row).length>0&&!definesItself(row))
 const blocks=[...treated.reduce((found,row)=>{
  const samples=[...used(row)].sort(natural),key=JSON.stringify(samples)
  return found.set(key,{samples,rows:[...(found.get(key)?.rows??[]),row]})
 },new Map<string,{samples:string[];rows:ConditionRow[]}>()).values()].map(({samples,rows}):ComparisonBlock=>{
  const from=conditions.filter(row=>row.samples.some(name=>samples.includes(name)))
  return {kind:'compared',dose:sharedDose([...rows,...from]),conditions:rows,controls:from,samples}
 }).sort((a,b)=>(a.dose??Infinity)-(b.dose??Infinity)||0)
 return [...blocks,...single('open',conditions.filter(row=>!used(row).length&&!usedBy(controls,row).length)),
  ...single('unused',[],conditions.filter(row=>definesItself(row)&&!blocks.some(block=>block.controls.includes(row)))),...single('excluded',left)]
}

const FIXED_TITLES:Partial<Record<BlockKind,string>>={open:'No control chosen yet',unused:'Control without a treatment',excluded:'Excluded from the calculation',all:''}
export const blockTitle=(block:ComparisonBlock,label:(condition:string)=>string):string=>
 FIXED_TITLES[block.kind]??(block.dose==null?`Compared with ${block.controls.map(row=>label(row.condition)).join(' + ')}`:concentrationLabel(block.dose))

export type NamedGroup={group:string;metadata:SampleMetadata}
const timeLabel=({timepoint,time_unit}:SampleMetadata)=>timepoint==null?'':`${time_unit==='hour'?'Hour':'Day'} ${timepoint}`
function shortLabel({group,metadata}:NamedGroup,prefix:string):string {
 const treatment=treatmentLabel(metadata,prefix),dose=metadata.concentration_nm,time=timeLabel(metadata),name=metadata.series||metadata.condition
 // Two doses in one name (a combination), or one that differs from the dose field: the short form would lose it.
 const doseLost=hasConcentration(name)&&(dose==null||inferConcentration(name)!==dose)
 return treatment==='Samples'||doseLost?withoutPrefix(group,prefix).replace(/_/g,' '):`${treatment}${dose==null?'':` ${concentrationLabel(dose)}`}${time?` · ${time}`:''}`
}
/** One treatment followed over time: the time is all that differs. */
const onlyTimeDiffers=(items:NamedGroup[])=>items.length>1&&items.every(({metadata})=>metadata.timepoint!=null)&&new Set(items.map(({metadata})=>timeLabel(metadata))).size===items.length
 &&new Set(items.map(({metadata})=>JSON.stringify([metadata.series,metadata.concentration_nm??null]))).size===1
/** Condition -> its name without the part all names share. Names that would become equal keep their full difference. */
export function conditionLabels(groups:NamedGroup[],prefix:string):Map<string,string> {
 const distinct=[...new Map(groups.map(item=>[item.group,item])).values()],labels=distinct.map(item=>onlyTimeDiffers(distinct)?timeLabel(item.metadata):shortLabel(item,prefix))
 return new Map(distinct.map((item,index)=>[item.group,labels.filter(label=>label===labels[index]).length>1?withoutPrefix(item.group,prefix).replace(/_/g,' '):labels[index]]))
}
/** One label per item, in order; conditions that differ only in cell line or confluency say which one they are. */
export function distinctLabels(items:NamedGroup[],prefix:string):string[] {
 const labels=conditionLabels(items,prefix),contexts=(label:string)=>new Set(items.filter(item=>labels.get(item.group)===label).map(item=>setupContext(item.metadata)))
 return items.map(item=>{const label=labels.get(item.group)!,context=setupContext(item.metadata);return context&&contexts(label).size>1?`${label} · ${context}`:label})
}
