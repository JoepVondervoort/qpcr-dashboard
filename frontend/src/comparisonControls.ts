import {concentrationLabel,sampleConcentration} from './concentrations'
import {sampleFactors} from './plotData'
import type {SetupSample} from './setupSamples'

/** Condition -> the control samples that define 1× for it. */
export type ComparisonControls=Record<string,string[]>
type Groups=Record<string,string>
export type ConditionRow={condition:string;rows:SetupSample[];samples:string[];doses:number[]}

const sameSet=(one:string[],two:string[])=>one.length===two.length&&one.every(name=>two.includes(name))
const dosesOf=(rows:SetupSample[])=>[...new Set(rows.map(row=>sampleConcentration(row.name,row.metadata)).filter((dose):dose is number=>dose!=null))].sort((a,b)=>a-b)

type Factor='cell_line'|'confluency'
const FACTORS:[Factor,string][]=[['cell_line','cell line'],['confluency','confluency']]
const factorsOf=(rows:SetupSample[],factor:Factor)=>[...new Set(rows.map(row=>sampleFactors(row.metadata)[factor].trim()).filter(Boolean))].sort()
/** Known to differ in cell line or confluency; what nobody filled in does not count as different. */
const otherContext=(one:SetupSample[],two:SetupSample[])=>FACTORS.filter(([factor])=>{const a=factorsOf(one,factor),b=factorsOf(two,factor);return a.length>0&&b.length>0&&!sameSet(a,b)})

/** The conditions of the samples being analysed, in natural order; samples without a condition are left out. */
export function conditionRows(rows:SetupSample[],groups:Groups):ConditionRow[] {
 const found=new Map<string,SetupSample[]>()
 for(const row of rows){const condition=(groups[row.name]??'').trim();if(condition)found.set(condition,[...(found.get(condition)??[]),row])}
 return [...found].map(([condition,members])=>({condition,rows:members,samples:members.map(row=>row.name),doses:dosesOf(members)}))
  .sort((a,b)=>a.condition.localeCompare(b.condition,undefined,{numeric:true,sensitivity:'base'}))
}

/** "CMV + DOX" is compared with "CMV - DOX": the same name with the plus turned into a minus. */
function withoutTreatment(condition:string,conditions:ConditionRow[]):ConditionRow|undefined {
 const plain=(text:string)=>text.toLowerCase().replace(/[–−]/g,'-').replace(/\s+/g,'')
 return condition.includes('+')?conditions.find(other=>other.condition!==condition&&plain(other.condition)===plain(condition).replaceAll('+','-')):undefined
}

/**
 * Proposes a control per condition from one set of control samples: of its own cell line and confluency, at the same dose,
 * or the only controls there are. A control of another cell line is only used when the scientist chose it.
 * A condition for which that is unclear is left out, so the scientist is asked. "CMV + DOX" is paired with "CMV - DOX"
 * unless the control was chosen by the scientist: then pairs only fill what that control leaves open.
 */
export function fillControls(rows:SetupSample[],groups:Groups,baselines:string[],chosen=false):ComparisonControls {
 const conditions=conditionRows(rows,groups),all=rows.filter(row=>baselines.includes(row.name))
 const pairs=conditions.flatMap(row=>{const plain=withoutTreatment(row.condition,conditions);return plain?[[row,plain] as const]:[]})
 const matched=(row:ConditionRow):string[]=>{
  const own=all.filter(control=>!otherContext(row.rows,[control]).length),oneContext=FACTORS.every(([factor])=>factorsOf(all,factor).length<=1)
  const controls=own.length||!chosen||!oneContext?own:all
  const sameDose=row.doses.length<=1?controls.filter(control=>sampleConcentration(control.name,control.metadata)===(row.doses[0]??null)):[]
  return (sameDose.length?sameDose:dosesOf(controls).length<=1?controls:[]).map(control=>control.name)
 }
 const filled=conditions.flatMap(row=>{
  if(row.samples.some(name=>baselines.includes(name)))return [[row.condition,matched(row)] as const]
  const plus=pairs.find(([treated])=>treated===row)?.[1],plain=pairs.find(([,untreated])=>untreated===row)?.[1]
  const pair=plus??plain
  const paired=pair&&!pair.samples.some(name=>baselines.includes(name))?pair.samples:[],shared=matched(row)
  return [[row.condition,(chosen?shared.length:!paired.length)?shared:paired] as const]
 })
 return Object.fromEntries(filled.filter(([,samples])=>samples.length>0))
}

/** The saved choices for the samples analysed now: excluded samples and former conditions drop out. */
export function currentControls(chosen:ComparisonControls,conditions:ConditionRow[]):ComparisonControls {
 const known=new Set(conditions.flatMap(row=>row.samples))
 return Object.fromEntries(conditions.map(row=>[row.condition,(chosen[row.condition]??[]).filter(name=>known.has(name))]).filter(([,samples])=>samples.length>0))
}

/** Every different control once, however many conditions share it. */
export const controlSets=(controls:string[][])=>[...new Map(controls.map(names=>[JSON.stringify([...names].sort()),names])).values()]
export const allControls=(controls:ComparisonControls)=>[...new Set(Object.values(controls).flat())]

/** Conditions that use this one as their control. */
export function usedBy(controls:ComparisonControls,row:ConditionRow):string[] {
 return Object.entries(controls).filter(([condition,samples])=>condition!==row.condition&&samples.some(name=>row.samples.includes(name))).map(([condition])=>condition)
}

/** The choice for every condition, and the earlier choice of conditions that became a control because another one uses them. */
export type ControlChange={controls:ComparisonControls;displaced:ComparisonControls}
/**
 * Chooses a control; the conditions it comes from become controls themselves and define their own 1×. When nothing uses
 * such a condition any more, it gets its earlier control back, so choosing a wrong one by mistake leaves no trace.
 */
export function chooseControl(controls:ComparisonControls,conditions:ConditionRow[],condition:string,samples:string[],displaced:ComparisonControls={}):ControlChange {
 const {[condition]:_own,...earlier}=displaced,next={...controls,[condition]:samples}
 const free=conditions.filter(row=>Object.hasOwn(earlier,row.condition)&&!usedBy(next,row).length)
 // Only a condition that is still its own control; it may have been given another control in the meantime.
 const restored={...next,...Object.fromEntries(free.filter(row=>sameSet(next[row.condition]??[],row.samples)).map(row=>[row.condition,earlier[row.condition]]))}
 const needed=conditions.filter(row=>{const used=row.samples.filter(name=>samples.includes(name));return used.length>0&&!used.every(name=>(restored[row.condition]??[]).includes(name))})
 return {
  controls:{...restored,...Object.fromEntries(needed.map(row=>[row.condition,row.samples]))},
  displaced:{...Object.fromEntries(Object.entries(earlier).filter(([name])=>!free.some(row=>row.condition===name))),
   ...Object.fromEntries(needed.filter(row=>row.condition!==condition&&restored[row.condition]?.length).map(row=>[row.condition,restored[row.condition]]))},
 }
}

/** The condition(s) the control samples come from; null when only some of a condition's samples were chosen. */
export function controlCondition(samples:string[],conditions:ConditionRow[]):string|null {
 return conditions.find(row=>sameSet(row.samples,samples))?.condition??null
}
export const controlLabel=(samples:string[],conditions:ConditionRow[])=>conditions.filter(row=>row.samples.some(name=>samples.includes(name))).map(row=>row.condition).join(' + ')

const doseText=(doses:number[])=>doses.map(concentrationLabel).join(', ')
/** A control at another dose is the scientist's choice, but never goes unmentioned. */
export function doseWarning(row:ConditionRow,samples:string[],conditions:ConditionRow[]):string|null {
 const doses=dosesOf(conditions.flatMap(other=>other.rows).filter(other=>samples.includes(other.name)))
 if(!row.doses.length||!doses.length||sameSet(row.doses.map(String),doses.map(String)))return null
 return `Different concentration: ${doseText(row.doses)} is compared with ${doseText(doses)}.`
}

/** A control of another cell line or confluency: allowed as well, and mentioned as well. */
export function contextWarning(row:ConditionRow,samples:string[],conditions:ConditionRow[]):string|null {
 const controls=conditions.flatMap(other=>other.rows).filter(other=>samples.includes(other.name))
 const found=otherContext(row.rows,controls).map(([factor,name])=>`Different ${name}: ${factorsOf(row.rows,factor).join(', ')} is compared with ${factorsOf(controls,factor).join(', ')}.`)
 return found.length?found.join(' '):null
}

/** Some cultures of a control left out: allowed, for example when one failed, but never unmentioned. */
export function partialWarning(samples:string[],conditions:ConditionRow[]):string|null {
 const parts=conditions.map(row=>({row,used:row.samples.filter(name=>samples.includes(name)).length})).filter(({row,used})=>used>0&&used<row.samples.length)
 return parts.length?`Uses ${parts.map(({row,used})=>`${used} of the ${row.samples.length} cultures of ${row.condition}`).join(' and ')} as control.`:null
}

export function controlIssues(controls:ComparisonControls,conditions:ConditionRow[]):string[] {
 const open=conditions.filter(row=>!controls[row.condition]?.length).map(row=>row.condition)
 const conflicts=conditions.filter(row=>usedBy(controls,row).length>0&&controls[row.condition]&&!controls[row.condition].some(name=>row.samples.includes(name)))
 return [...(open.length?[`Choose what to compare ${open.join(', ')} with, or exclude ${open.length===1?'it':'them'}.`]:[]),
  ...conflicts.map(row=>`${row.condition} is used as a control, so it defines 1× and cannot be compared with another condition.`)]
}
export const sameControls=(one:ComparisonControls,two:ComparisonControls)=>{
 const keys=Object.keys(one)
 return keys.length===Object.keys(two).length&&keys.every(key=>two[key]&&sameSet(one[key],two[key]))
}
