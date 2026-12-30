import {mean,type Observation} from './plotData'
import {foldSummary,type YScale} from './logScale'
import {spreadOf,type Spread} from './errorBars'
import {figureCategories} from './figureConditions'

/** spread is the SD or SEM of the cultures; on a log axis its ×/÷ factor (2^SD of log2 values). */
export type ReadoutRow={series:string;seriesLabel:string;category:string;categoryLabel:string;isControl:boolean;center:number;spread:number|null;n:number}

const byLabel=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true})

/** One summary per series and time point, in the same order as the figure legend and axis. */
export function readoutRows(observations:Observation[],kind:'ct'|'expression',scale:YScale,spread:Spread='sd'):ReadoutRow[] {
 const series=[...new Map(observations.map(o=>[o.series,o.seriesLabel])).entries()].sort((a,b)=>byLabel(a[1],b[1]))
 const categories=figureCategories(observations)
 return series.flatMap(([key,label])=>categories.flatMap(category=>{
  const values=observations.filter(o=>o.series===key&&o.category===category.key).map(o=>mean(o.values)).filter((v):v is number=>v!=null)
  if(!values.length)return []
  const base={series:key,seriesLabel:label,category:category.key,categoryLabel:category.label,isControl:observations.some(o=>o.series===key&&o.category===category.key&&o.control?.isControl),n:values.length}
  if(kind==='expression'&&scale==='log2'){const summary=foldSummary(values,'log2',spread);return summary?[{...base,center:summary.center,spread:summary.spread==null?null:2**summary.spread,n:values.filter(v=>v>0).length}]:[]}
  return [{...base,center:mean(values)!,spread:spreadOf(values,spread)}]
 }))
}
