import {useState,type ReactNode} from 'react'
import type {AnalysisResult,RawRecord,SampleMetadata,SampleRow} from './types'
import {sampleAnnotation,sampleKey,mean,categoryLabel,seriesLabel} from './plotData'
import {comparisonOrder} from './comparisonOrder'
import {conditionAxis} from './conditionAxis'
import {chosenControl,sampleControl} from './figureConditions'
import {FoldLegend} from './FoldLegend'
import {ctColor,ctDomain,foldColor,foldLabel,foldLimit,groupColumns,sortRows,textOn,typicalN,type GeneOrder} from './heatmapLayout'
export type Availability={run:string;assay:string;result?:AnalysisResult;reason:string;stale:boolean;reference?:boolean}
export type CellContext={run:string;series:string;time:string;label:string;condition:string|null}
type Column={key:string;run:string;runName:string;runLabel:string;series:string;time:number|null;unit:'day'|'hour';condition:string;label:string;group:string;groupLabel:string;control:string;isControl:boolean}
type Cell={column:Column;value:number|null;n:number;item?:Availability;label:string;display:string;/** This gene was not detected in its control, so its 1× is here instead. */ownControl?:boolean}

// Narrower than this a condition name no longer reads; the table then scrolls beside the fixed gene names.
const GENE_WIDTH=112,CONDITION_WIDTH=74
const runLabel=(name:string)=>name.match(/_(\d+)$/)?.[1]?`Run ${name.match(/_(\d+)$/)![1]}`:name

export function OverviewHeatmap({records,annotations,targets,availability,onInspect,raw=false,kindToggle,empty,exclusions={},sampleExclusions={}}:{kindToggle?:ReactNode;/** Shown instead of the table when there is nothing to compare yet. */empty?:string;records:RawRecord[];annotations:Record<string,SampleMetadata>;targets:string[];availability:Availability[];raw?:boolean;exclusions?:Record<string,string>;sampleExclusions?:Record<string,string[]>;onInspect:(assay:string,context?:CellContext)=>void}) {
 const [order,setOrder]=useState<GeneOrder>('assay')
 const meta=(r:Pick<RawRecord,'run_id'|'sample'>)=>sampleAnnotation(annotations,r.run_id,r.sample)
 const includedSamples=new Set(records.map(r=>sampleKey(r.run_id,r.sample)))
 const severalRuns=new Set(records.map(r=>r.run_id)).size>1
 const controlOf=(r:RawRecord)=>{const result=availability.find(a=>a.run===r.run_id&&a.result)?.result;return result&&chosenControl(result,r.sample)}
 const inColumn=(r:RawRecord,c:Pick<Column,'run'|'series'|'time'|'unit'|'condition'>)=>{const m=meta(r);return r.run_id===c.run&&m.series===c.series&&m.timepoint===c.time&&m.time_unit===c.unit&&(c.time!=null||m.condition===c.condition)}
 const found:Column[]=[...new Map(records.map(r=>{
  const m=meta(r),timed=m.timepoint!=null,key=JSON.stringify([r.run_id,m.series,m.time_unit,m.timepoint??m.condition])
  // The run is named only when there are several, and a condition is never named twice.
  const groupLabel=[timed?seriesLabel(m.series):'',severalRuns?runLabel(r.run_name):''].filter(Boolean).join(' · ')
  return [key,{key,run:r.run_id,runName:r.run_name,runLabel:runLabel(r.run_name),series:m.series,time:m.timepoint,unit:m.time_unit,condition:m.condition,label:categoryLabel(m),group:JSON.stringify([r.run_id,timed?m.series:null]),groupLabel,control:'',isControl:false}]
 })).values()].map(column=>{
  const own=new Map(records.filter(r=>inColumn(r,column)).map(r=>[r.sample,controlOf(r)]))
  const controls=[...own.values()]
  return {...column,control:controls.find(Boolean)?.name??'',isControl:controls.some(control=>control?.isControl)}
 })
 const byRun=(a:Column,b:Column)=>a.runLabel.localeCompare(b.runLabel,undefined,{numeric:true})||a.run.localeCompare(b.run)
 const columns:Column[]=[...comparisonOrder(found.filter(column=>column.time==null)).sort(byRun),
  ...found.filter(column=>column.time!=null).sort((a,b)=>a.series.localeCompare(b.series,undefined,{numeric:true})||byRun(a,b)||a.time!-b.time!)]
 // Within one run the columns are named as in the figures: shared words once, and a treatment beside its control.
 const naming=conditionAxis(severalRuns||columns.some(column=>column.time!=null)?[]:columns)
 const groups=naming.brackets.length?naming.brackets.map(bracket=>({label:bracket.label,span:bracket.keys.length})):groupColumns(columns)

 function cell(assay:string,column:Column):Cell {
  const item=availability.find(v=>v.run===column.run&&v.assay===assay),result=item?.result
  if(raw){
   const rows=records.filter(r=>r.assay===assay&&inColumn(r,column)&&r.ct!=null&&r.status==='detected'&&!r.omit&&!exclusions[r.measurement_id!]&&!sampleExclusions[r.run_id]?.includes(r.sample))
   const means=[...new Set(rows.map(r=>r.sample))].flatMap(sample=>{const avg=mean(rows.filter(r=>r.sample===sample).map(r=>r.ct!));return avg==null?[]:[avg]})
   const value=mean(means)
   return {column,value,n:means.length,item,label:value==null?'No detected Ct':`${value.toFixed(1)} Ct`,display:value==null?'—':value.toFixed(1)}
  }
  const inCell=(row:SampleRow)=>{
   const m=sampleAnnotation(result!.sample_instances??result!.sample_metadata,column.run,row.sample)
   return includedSamples.has(sampleKey(column.run,row.sample))&&m.series===column.series&&m.timepoint===column.time&&m.time_unit===column.unit&&(m.timepoint!=null||m.condition===column.condition)
  }
  const values=result?.samples.flatMap(row=>inCell(row)&&row.fold_change!=null&&row.fold_change>0&&result.sample_groups?.[row.sample]?[row.fold_change]:[])??[]
  // Time points before a later baseline (target not detected at the chosen one) are not normalized.
  const beforeBaseline=Boolean(result?.samples.some(row=>row.result_status==='before_baseline'&&inCell(row)))
  // Geometric mean, 2^(mean log2 FC): matches the log2 figures, and a baseline reads exactly 1×.
  const logMean=mean(values.map(Math.log2)),value=logMean==null?null:2**logMean
  const label=item?.reference?'Reference':value!=null?foldLabel(value):beforeBaseline?'Before the first time point where it was detected':item?.result?'Missing samples':item?.reason?.startsWith('Not calculated')?'Not calculated':'Unavailable'
  const ownControl=!column.isControl&&value!=null&&Boolean(result?.samples.some(row=>inCell(row)&&sampleControl(result,row.sample)?.isControl))
  return {column,value,n:values.length,item,label,ownControl,display:item?.reference?'ref':value!=null?foldLabel(value):'—'}
 }

 const matrix=targets.map(assay=>{const cells=columns.map(column=>cell(assay,column));const effects=cells.filter(c=>!c.column.isControl&&c.value!=null&&c.value>0).map(c=>Math.abs(Math.log2(c.value!)));return {assay,cells,effect:effects.length?Math.max(...effects):null,empty:!raw&&cells.every(c=>c.value==null&&!c.item?.reference)}})
 const rows=sortRows(matrix.filter(row=>!row.empty),order),unavailable=matrix.filter(row=>row.empty)
 const limit=foldLimit(raw?[]:rows.flatMap(row=>row.cells.flatMap(c=>c.value==null?[]:[c.value])))
 const domain=ctDomain(rows.flatMap(row=>row.cells.flatMap(c=>c.value==null?[]:[c.value])))
 // n is shown once per column (its usual value); cells only flag genes with a different n.
 const columnN=new Map(columns.map(column=>[column.key,typicalN(rows.flatMap(row=>row.cells.filter(c=>c.column.key===column.key&&c.value!=null).map(c=>c.n)))]))
 const calculated=availability.filter(a=>a.result)
 const markStale=!raw&&calculated.some(a=>a.stale)&&!calculated.every(a=>a.stale)
 const context=(c:Column):CellContext=>({run:c.run,series:c.series,time:c.time==null?'all':`${c.unit}:${c.time}`,condition:c.time==null?c.condition:null,label:`${c.runName} · ${seriesLabel(c.series)} · ${c.label}`})

 function renderCell(assay:string,c:Cell) {
  const stale=!raw&&Boolean(c.item?.stale)
  const classes=['heat-cell',c.value==null?'empty-cell':'',c.label==='Not calculated'?'uncalculated-cell':'',c.item?.reference&&!raw?'reference-cell':'',c.column.isControl&&!raw?'baseline-cell':''].filter(Boolean).join(' ')
  const background=raw?ctColor(c.value,domain):foldColor(c.item?.reference?null:c.value,limit)
  const exceptionalN=c.value!=null&&columnN.get(c.column.key)!==c.n
  const detail=c.value==null?(raw?'No included detected Ct values':c.item?.reason??'No complete sample results'):`${raw?'Mean Ct':'Geometric mean fold change'} ${Number(c.value.toPrecision(4))}; n = ${c.n} cultures${raw?'':`; log2 = ${Math.log2(c.value).toFixed(2)}`}`
  return <td key={c.column.key}><button className={classes} style={{background,color:textOn(background)}} onClick={()=>onInspect(assay,context(c.column))}
   aria-label={`${assay} · ${c.column.runName} · ${seriesLabel(c.column.series)} · ${c.column.label}: ${c.label}`}
   title={`${assay} · ${seriesLabel(c.column.series)} · ${c.column.runName} · ${c.column.label}\n${stale?'Out of date: recalculate to update.\n':''}${detail}${c.ownControl?'\nNot detected in the control, so this gene is compared with this time point.':''}\nClick to see its cultures and wells.`}>
   <span className="heat-value">{c.display}{stale&&markStale?<sup aria-hidden="true">†</sup>:null}</span>{(exceptionalN||c.ownControl)&&<small className="heat-n">{[c.ownControl?'own control':'',exceptionalN?`n=${c.n}`:''].filter(Boolean).join(' · ')}</small>}</button></td>
 }

 return <section className="overview-heatmap">
  <div className="section-heading"><div><h3>{raw?'Raw Ct of all genes':'Fold change of all genes'}</h3>
   <p className="dashboard-footnote">{raw?'Mean Ct of the cultures; darker is a lower Ct, so more template.':'Geometric mean of the cultures against their control; — means no result, not zero.'} Click a cell to see it in the chart.{naming.shared&&<> All conditions: <strong>{naming.shared}</strong>.</>}</p></div>
   <div className="heat-tools">{kindToggle}{!raw&&!empty&&<label className="inline-select">Order<select aria-label="Gene order" value={order} onChange={e=>setOrder(e.target.value as GeneOrder)}><option value="assay">Gene name</option><option value="effect">Largest change first</option></select></label>}
    {empty?null:raw?<figure className="heat-legend" aria-label={`Ct color scale from ${domain[0]} (dark) to ${domain[1]} (light)`}><figcaption>Mean Ct</figcaption><i style={{background:`linear-gradient(90deg,${ctColor(domain[0],domain)},${ctColor(domain[1],domain)})`}}/><span><span>{domain[0]}</span><span>{domain[1]}</span></span></figure>
     :<FoldLegend limit={limit}/>}</div></div>
  {empty?<p className="dashboard-empty">{empty}</p>:!targets.length||!columns.length?<div className="dashboard-empty">No genes or conditions match these filters. Change the filters or select genes.</div>:<div className="heatmap-scroll"><table className="heat-table" data-raw={raw} style={{minWidth:GENE_WIDTH+columns.length*CONDITION_WIDTH}}>
   <colgroup><col className="heat-gene-col"/>{columns.map(c=><col key={c.key}/>)}</colgroup>
   <thead>{groups.length>0&&<tr><th rowSpan={2} className="heat-corner">Gene</th>{groups.map((group,i)=><th key={i} colSpan={group.span} className="heat-group">{group.label}</th>)}</tr>}
    <tr>{!groups.length&&<th className="heat-corner">Gene</th>}{columns.map(c=><th key={c.key} className={c.isControl&&!raw?'baseline-col':''}><strong title={c.label}>{naming.short[c.key]??c.label}</strong><small>{[c.isControl&&!raw?'control':'',columnN.get(c.key)!=null?`n = ${columnN.get(c.key)}`:''].filter(Boolean).join(' · ')}</small></th>)}</tr></thead>
   <tbody>{rows.map(row=><tr key={row.assay}><th><button className="heat-gene" onClick={()=>onInspect(row.assay)} aria-label={`Inspect ${row.assay}`}>{row.assay}</button></th>{row.cells.map(c=>renderCell(row.assay,c))}</tr>)}</tbody></table></div>}
  {(unavailable.length>0||markStale)&&<p className="heat-footnote">{markStale&&<span>† Out of date: recalculate to update. </span>}{unavailable.length>0&&<>No expression result for {unavailable.map((row,i)=><span key={row.assay}>{i?', ':''}<button className="text-button" aria-label={`Inspect ${row.assay}`} title={row.cells.find(c=>c.item?.reason)?.item?.reason} onClick={()=>onInspect(row.assay)}>{row.assay}</button></span>)}. Select one to see why.</>}</p>}
 </section>
}
