import {mean} from './plotData'
import {foldSummary,type YScale} from './logScale'
import type {Spread} from './errorBars'
import type {AnalysisResult,RawRecord,SampleRow} from './types'

export type WellCt={well:string|null;ct:number}
export type LeftOut={well:string;ct:number|null;reason:string}
export type GeneStep={gene:string;role:'target'|'reference';wells:WellCt[];mean:number|null;leftOut:LeftOut[]}
export type ControlStep={sample:string;deltaCt:number|null}
export type CalculationSteps={sample:string;condition:string;genes:GeneStep[];targetMean:number|null;referenceMean:number|null;deltaCt:number|null
 controls:ControlStep[];controlDeltaCt:number|null;deltaDeltaCt:number|null;foldChange:number|null;log2FoldChange:number|null;isControl:boolean
 /** Why there is no fold change, when there is none. */
 problem:string|null
 /** False when these steps do not give the saved value: never shown as if they did. */
 reproduces:boolean}

type Wells=Pick<RawRecord,'well'|'sample'|'assay'|'ct'|'status'|'omit'|'run_id'|'measurement_id'>
const TOLERANCE=1e-6
const detected=(record:Wells)=>record.ct!=null&&Number.isFinite(record.ct)&&record.status==='detected'

function leftOutReason(record:Wells,exclusions:Record<string,string>):string|null {
 const excluded=exclusions[record.measurement_id??'']
 return excluded??(record.omit?'omitted by the instrument':detected(record)?null:'no Ct detected')
}

/** The saved Cts with their wells. Wells are named only while they still hold exactly the Cts that were used. */
function geneStep(gene:string,role:GeneStep['role'],values:number[],records:Wells[],exclusions:Record<string,string>):GeneStep {
 const here=records.filter(record=>record.assay===gene),used=here.filter(record=>leftOutReason(record,exclusions)==null)
 const same=used.length===values.length&&used.every((record,index)=>record.ct===values[index])
 return {gene,role,mean:mean(values),wells:values.map((ct,index)=>({well:same?used[index].well:null,ct})),
  leftOut:here.flatMap(record=>{const reason=leftOutReason(record,exclusions);return reason==null?[]:[{well:record.well,ct:record.ct,reason}]})}
}

const close=(a:number|null|undefined,b:number|null|undefined)=>a==null||b==null?a==null&&b==null:Math.abs(a-b)<=TOLERANCE*Math.max(1,Math.abs(b))

function problemOf(row:SampleRow,genes:GeneStep[],controls:ControlStep[]):string|null {
 if(row.fold_change!=null)return null
 const missing=genes.filter(gene=>gene.mean==null).map(gene=>gene.gene)
 if(missing.length)return `No usable Ct for ${missing.join(', ')}, so ΔCt cannot be calculated.`
 if(row.result_status==='before_baseline')return 'This time point comes before the first one where the gene was detected, which defines 1×.'
 return row.comparison_problem??`The control${controls.length?` (${controls.map(control=>control.sample).join(', ')})`:''} has no usable ΔCt.`
}

/** Every step from this culture's qPCR wells to its fold change, recalculated and compared with the saved value. */
export function calculationSteps(result:AnalysisResult,sample:string,records:Wells[],exclusions:Record<string,string>):CalculationSteps|null {
 const row=result.samples.find(item=>item.sample===sample)
 if(!row)return null
 const own=records.filter(record=>record.run_id===result.run_id&&record.sample===sample)
 const genes=[geneStep(result.target_assay,'target',row.target_ct_values,own,exclusions),...result.reference_assays.map(gene=>geneStep(gene,'reference',row.reference_ct_values[gene]??[],own,exclusions))]
 const references=genes.slice(1).map(gene=>gene.mean)
 const targetMean=genes[0].mean,referenceMean=references.includes(null)?null:mean(references as number[])
 const deltaCt=targetMean==null||referenceMean==null?null:targetMean-referenceMean
 const names=row.baseline_samples??result.effective_baseline_samples??result.baseline_samples??[]
 const controls=names.map(name=>({sample:name,deltaCt:result.samples.find(item=>item.sample===name)?.delta_ct??null}))
 const controlValues=controls.flatMap(control=>control.deltaCt==null?[]:[control.deltaCt])
 const controlDeltaCt=controlValues.length===controls.length?mean(controlValues):null
 const usable=row.fold_change!=null&&deltaCt!=null&&controlDeltaCt!=null
 const deltaDeltaCt=usable?deltaCt-controlDeltaCt:null
 const foldChange=deltaDeltaCt==null?null:2**-deltaDeltaCt
 return {sample,condition:result.sample_groups?.[sample]??'',genes,targetMean,referenceMean,deltaCt,controls,controlDeltaCt,deltaDeltaCt,foldChange,
  log2FoldChange:deltaDeltaCt==null?null:-deltaDeltaCt,isControl:names.includes(sample),problem:problemOf(row,genes,controls),
  reproduces:close(foldChange,row.fold_change)&&close(deltaCt,row.delta_ct)}
}

export type ConditionStep={condition:string;cultures:{sample:string;foldChange:number}[];center:number;/** SD on the scale of the axis. */sd:number|null;/** What the error bars show: this SD, or the SEM made from it. */spread:number|null;spreadKind:Spread;scale:YScale}

/** How the cultures of one condition become the line and whiskers in the figure; shown leaves out what a filter hides. */
export function conditionStep(result:AnalysisResult,sample:string,scale:YScale,shown:(sample:string)=>boolean=()=>true,spreadKind:Spread='sd'):ConditionStep|null {
 const condition=result.sample_groups?.[sample]
 if(!condition)return null
 const cultures=result.samples.flatMap(row=>result.sample_groups?.[row.sample]===condition&&row.fold_change!=null&&shown(row.sample)?[{sample:row.sample,foldChange:row.fold_change}]:[])
 const values=cultures.map(culture=>culture.foldChange),summary=foldSummary(values,scale),drawn=foldSummary(values,scale,spreadKind)
 return summary&&{condition,cultures,center:summary.center,sd:summary.spread,spread:drawn?.spread??null,spreadKind,scale}
}

/** The culture to explain before one is clicked: a treated one with a result, because a control only shows 1×. */
export function defaultCulture(analyses:AnalysisResult[]):{run:string;sample:string}|null {
 const rows=analyses.flatMap(result=>result.samples.filter(row=>row.fold_change!=null&&result.sample_groups?.[row.sample]).map(row=>({run:result.run_id,sample:row.sample,control:(row.baseline_samples??result.effective_baseline_samples??result.baseline_samples??[]).includes(row.sample)})))
 const chosen=rows.find(row=>!row.control)??rows[0]
 return chosen?{run:chosen.run,sample:chosen.sample}:null
}

/** Cycles with two decimals and a real minus sign. */
export function cycles(value:number|null):string {
 if(value==null)return '—'
 const text=Math.abs(value).toFixed(2)
 return value<0&&Number(text)!==0?`−${text}`:text
}
/** Three significant figures. */
export function folds(value:number|null):string {
 if(value==null)return '—'
 const text=value.toPrecision(3)
 return `${text.includes('e')?String(Number(text)):text}×`
}
