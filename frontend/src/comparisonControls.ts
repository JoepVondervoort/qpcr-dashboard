import {concentrationLabel,sampleConcentration} from './concentrations'
import type {SetupSample} from './setupSamples'

/** Condition -> the control samples that define 1× for it. */
export type ComparisonControls=Record<string,string[]>
type Groups=Record<string,string>
export type ConditionRow={condition:string;rows:SetupSample[];samples:string[];doses:number[]}

const sameSet=(one:string[],two:string[])=>one.length===two.length&&one.every(name=>two.includes(name))
const dosesOf=(rows:SetupSample[])=>[...new Set(rows.map(row=>sampleConcentration(row.name,row.metadata)).filter((dose):dose is number=>dose!=null))].sort((a,b)=>a-b)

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
 * Proposes a control per condition from one set of control samples: at the same dose, or the only controls there are.
 * A condition for which that is unclear is left out, so the scientist is asked.
 */
export function fillControls(rows:SetupSample[],groups:Groups,baselines:string[]):ComparisonControls {
 const conditions=conditionRows(rows,groups),controls=rows.filter(row=>baselines.includes(row.name)),controlDoses=dosesOf(controls)
 const atDose=(dose:number|null)=>controls.filter(row=>sampleConcentration(row.name,row.metadata)===dose).map(row=>row.name)
 const pairs=conditions.flatMap(row=>{const plain=withoutTreatment(row.condition,conditions);return plain?[[row,plain] as const]:[]})
 const matched=(row:ConditionRow):string[]=>{
  const sameDose=row.doses.length<=1?atDose(row.doses[0]??null):[]
  return sameDose.length?sameDose:controlDoses.length<=1?controls.map(control=>control.name):[]
 }
 const filled=conditions.flatMap(row=>{
  if(row.samples.some(name=>baselines.includes(name)))return [[row.condition,matched(row)] as const]
  const plus=pairs.find(([treated])=>treated===row)?.[1],plain=pairs.find(([,untreated])=>untreated===row)?.[1]
  const pair=plus??plain
  return [[row.condition,pair&&!pair.samples.some(name=>baselines.includes(name))?pair.samples:matched(row)] as const]
 })
 return Object.fromEntries(filled.filter(([,samples])=>samples.length>0))
}

/** The saved choices for the samples analysed now: excluded samples and former conditions drop out. */
export function currentControls(chosen:ComparisonControls,conditions:ConditionRow[]):ComparisonControls {
 const known=new Set(conditions.flatMap(row=>row.samples))
 return Object.fromEntries(conditions.map(row=>[row.condition,(chosen[row.condition]??[]).filter(name=>known.has(name))]).filter(([,samples])=>samples.length>0))
}

export const allControls=(controls:ComparisonControls)=>[...new Set(Object.values(controls).flat())]

/** Conditions that use this one as their control. */
export function usedBy(controls:ComparisonControls,row:ConditionRow):string[] {
 return Object.entries(controls).filter(([condition,samples])=>condition!==row.condition&&samples.some(name=>row.samples.includes(name))).map(([condition])=>condition)
}

/** Chooses a control; the conditions it comes from become controls themselves and define their own 1×. */
export function chooseControl(controls:ComparisonControls,conditions:ConditionRow[],condition:string,samples:string[]):ComparisonControls {
 const next={...controls,[condition]:samples}
 const own=conditions.filter(row=>{const used=row.samples.filter(name=>samples.includes(name));return used.length>0&&!used.every(name=>(next[row.condition]??[]).includes(name))})
 return {...next,...Object.fromEntries(own.map(row=>[row.condition,row.samples]))}
}

/** Keeps each choice when conditions are renamed in Check samples. */
export function movedControls(controls:ComparisonControls,before:Groups,after:Groups):ComparisonControls {
 return Object.fromEntries(Object.entries(before).filter(([sample,condition])=>controls[condition]&&after[sample]).map(([sample,condition])=>[after[sample],controls[condition]]))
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
