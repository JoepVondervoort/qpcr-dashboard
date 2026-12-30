import {analysisStale} from './concentrations'
import {TEST_NAME} from './significance'
import type {AnalysisResult} from './types'
import type {Observation} from './plotData'

export type Evidence={condition:string;run:string;n:number;controlN:number;/** Holm-adjusted. */p:number|null;method:string;/** Comparisons that were corrected together. */planned:number
 status:'significant'|'not_significant'|'waiting'|'not_tested'|'historical';reason:string;partial:boolean;/** Another condition stands at the same place, so a mark would be read as theirs together. */crowded:boolean
 /** Where the p-value belongs in the figure; absent when it would not describe what is shown there. */
 series?:string;category?:string}

/** The saved comparison of each condition in a figure. The server leaves out p-values while something is unconfirmed. */
export function resultEvidence(result:AnalysisResult,points:Observation[],revision:number):Evidence[] {
 const stats=result.statistics
 if(!stats)return[]
 return stats.comparisons.flatMap(comparison=>{
  const complete=result.samples.filter(row=>row.delta_ct!=null&&row.fold_change!=null&&result.sample_groups?.[row.sample]===comparison.condition)
  const shown=points.filter(point=>point.run===result.run_id&&complete.some(row=>row.sample===point.sample))
  if(!shown.length)return[]
  const partial=new Set(shown.map(point=>point.sample)).size!==complete.length||complete.length!==comparison.n
  const historical=analysisStale(result,revision),adjusted=comparison.adjusted_p_value
  const p=Object.hasOwn(TEST_NAME,stats.method)&&comparison.status==='tested'&&adjusted!=null&&Number.isFinite(adjusted)?adjusted:null
  const place=(point:Observation)=>JSON.stringify([point.series,point.category]),locations=new Set(shown.map(place))
  const crowded=points.some(point=>locations.has(place(point))&&!shown.includes(point)&&result.sample_groups?.[point.sample]!==comparison.condition)
  const status=historical?'historical':p!=null?p<stats.alpha?'significant':'not_significant':comparison.status==='waiting'?'waiting':'not_tested'
  return [{condition:comparison.condition,run:result.run_id,n:comparison.n,controlN:comparison.control_n,p,method:stats.method,planned:stats.batch_planned_comparison_count??stats.planned_comparison_count??stats.comparisons.length,
   status,reason:comparison.reason,partial,crowded,...(p!=null&&!historical&&!partial&&!crowded&&locations.size===1?{series:shown[0].series,category:shown[0].category}:{})}]
 })
}
