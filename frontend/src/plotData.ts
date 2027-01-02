import type { SampleMetadata, AnalysisResult } from './types'
import {findTime,splitReplicate,timeAt,withoutTime} from './timeTokens'
import {inferConcentration,sampleConcentration,withConcentration} from './concentrations'
import {withContext} from './contextNames'

export const mean = (values: number[]) => values.length ? values.reduce((a,b) => a+b,0)/values.length : null
export const sampleSD = (values: number[]) => values.length > 1 ? Math.sqrt(values.reduce((sum,x) => sum + (x-mean(values)!)**2,0)/(values.length-1)) : null
export function suggestedMetadata(sample: string): SampleMetadata {
  const {condition,replicate} = splitReplicate(sample)
  const time = findTime(condition)
  return {condition, replicate, series: time?.value != null ? withoutTime(condition,time) || condition : condition,
    timepoint: time ? time.value : null, time_unit: time?.unit ?? 'day', concentration_nm:inferConcentration(condition)}
}
/** Short names per part: "HeLa · LAD_confluency_100%" is "HeLa · 100% confluency". */
export function seriesLabel(series: string) {
  return series.split(' · ').map(part => {
    const confluency = part.match(/confluency[_\s]*(\d+)%/i)
    return confluency ? `${confluency[1]}% confluency` : part.replace(/_/g,' ')
  }).join(' · ')
}
export function categoryLabel(metadata: SampleMetadata) {
  return metadata.timepoint == null ? withConcentration(metadata.condition,metadata.concentration_nm).replace(/_/g,' ') : `${metadata.time_unit === 'hour' ? 'Hour' : 'Day'} ${metadata.timepoint}`
}
/** `unnamed`: wells without a sample name. Which of them are one culture is unknown, so they have no mean and no n. */
export type Observation = {unnamed?: boolean; sample: string; run: string; series: string; seriesLabel: string; category: string; categoryLabel: string; time: number | null; unit: string; values: number[]; /** The position on the plate of each value of a Ct figure. */wells?: string[]; omitted?: number[]; omittedDetails?: {well:string;reason:string}[]; source: string; replicate: string; data?: Record<string,unknown>[]; methods?:Record<string,unknown>
  /** What this culture is compared with, and whether it belongs to that control itself. */
  control?: {name:string;label:string;isControl:boolean}}
export function observation(sample: string, run: string, runName: string, metadata: SampleMetadata, values: number[], source: string): Observation {
  const shortRun = runName.match(/_(\d+)$/)?.[1]
  const series=withConcentration(metadata.series,metadata.concentration_nm)
  return {sample, run, series: `${run}:${metadata.timepoint == null ? '' : series}`,
    seriesLabel: metadata.timepoint == null ? (shortRun ? `Run ${shortRun}` : runName) : `${seriesLabel(series)} · ${shortRun ? `Run ${shortRun}` : runName}`,
    category: metadata.timepoint == null ? withConcentration(metadata.condition,metadata.concentration_nm) : `${metadata.time_unit}:${metadata.timepoint}`,
    categoryLabel: categoryLabel(metadata), time: metadata.timepoint, unit: metadata.time_unit, values, source, replicate: metadata.replicate}
}
/** The number of cultures with a value at each place of a figure; wells without a sample name are no cultures. */
export function culturesPerPlace(points:Observation[]):number[] {
  const counts=new Map<string,number>()
  for(const {unnamed,values,series,category} of points)if(!unnamed&&values.length){const place=JSON.stringify([series,category]);counts.set(place,(counts.get(place)??0)+1)}
  return [...counts.values()]
}
export function latestAnalyses<T extends {run_id: string; target_assay: string}>(results: T[]): T[] {
  const seen = new Set<string>()
  return results.filter(result => { const key = `${result.run_id}\u0000${result.target_assay}`; if (seen.has(key)) return false; seen.add(key); return true })
}

export const sampleKey=(run:string,sample:string)=>JSON.stringify([run,sample])
export function sampleAnnotation(mapping:Record<string,SampleMetadata>|undefined, run:string, sample:string):SampleMetadata {
 const m=mapping?.[sampleKey(run,sample)]??mapping?.[sample]??suggestedMetadata(sample),dose=sampleConcentration(sample,m)
 return dose==null?m:{...m,concentration_nm:dose,condition:withConcentration(m.condition,dose),series:withConcentration(m.series,dose)}
}
export function coherentAnalyses(results:AnalysisResult[]):AnalysisResult[] {
 const sorted=[...results].sort((a,b)=>(b.created_at??'').localeCompare(a.created_at??''))
 const profile=(r:AnalysisResult)=>r.profile_id??JSON.stringify([r.reference_assays,r.baseline_samples??r.baseline_sample,r.sample_groups,r.excluded_samples,r.excluded_measurements])
 const selected=new Map<string,string>()
 for(const r of sorted)if(!selected.has(r.run_id))selected.set(r.run_id,profile(r))
 return latestAnalyses(sorted.filter(r=>selected.get(r.run_id)===profile(r)))
}

/** The annotation with everything in its names that sets a condition apart, for views; edits start from sampleAnnotation. */
export function namedAnnotation(mapping:Record<string,SampleMetadata>|undefined, run:string, sample:string):SampleMetadata {
 const m=sampleAnnotation(mapping,run,sample)
 return {...m,condition:withContext(m.condition,m),series:withContext(m.series,m)}
}

/** The condition a culture belongs to: every row of Check samples has its own. */
export function analysisGroup(m:SampleMetadata):string {
 const condition=withConcentration(m.condition.trim(),m.concentration_nm)
 if(m.timepoint==null)return withContext(condition,m)
 // The time leaves the name before the cell line joins it: "D283" is a cell line, not day 283.
 const time=timeAt(condition,m)
 const base=withContext((time?withoutTime(condition,time):condition).replace(/^[ _·-]+|[ _·-]+$/g,''),m)
 return `${base||m.series} · ${m.time_unit==='hour'?'Hour':'Day'} ${m.timepoint}`
}

// Explicit annotations override conservative name-based suggestions, including a blank value.
export function sampleFactors(metadata: SampleMetadata): {cell_line:string;confluency:string} {
 const label=`${metadata.condition} ${metadata.series}`
 const line=label.match(/(?:^|[ _-])(HDFn|HeLa|AF22)(?=$|[ _-])/i)?.[1]??''
 const confluency=label.match(/confluen(?:cy|ce)[ _-]*(\d+(?:\.\d+)?)\s*%/i)?.[1]
 return {cell_line:metadata.cell_line??line,confluency:metadata.confluency??(confluency?`${Number(confluency)}%`:'')}
}
