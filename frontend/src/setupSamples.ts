import type {Experiment,RawRecord,SampleMetadata} from './types'
import {sampleAnnotation,sampleKey} from './plotData'
import {sharedPrefix,withoutPrefix} from './sampleNames'
import {findTime,withoutTime} from './timeTokens'
import {UNASSIGNED} from './sampleNumbering'

export type SetupSample={key:string;run:string;name:string;metadata:SampleMetadata;records:RawRecord[]}
export type SetupGroup={key:string;run:string;metadata:SampleMetadata;samples:SetupSample[]}
export type ControlChoice={key:string;label:string;samples:string[]}
export type AnalysisSetupDraft={analysisConfig:{targetAssay:string;referenceAssays:string[];baselineSample:string};baselineSamples:string[];comparisonControls?:Record<string,string[]>;excludedSamples:Record<string,string>;hitThreshold:number;statisticsMethod:string;assumptionsConfirmed:boolean;analyseAll?:boolean;context_revision?:number}
export function readSetupDraft(experiment:Experiment,run:string):AnalysisSetupDraft|null {
 try{
  const value=experiment.analysis_setup_drafts?.[run]
  if(!value||value.context_revision!==experiment.context_revision||!value.analysisConfig||!Array.isArray(value.analysisConfig.referenceAssays)||!Array.isArray(value.baselineSamples)||typeof value.excludedSamples!=='object'||!value.excludedSamples||!Number.isFinite(value.hitThreshold)||!['descriptive','welch'].includes(value.statisticsMethod))return null
  return value
 }catch{return null}
}

export function setupSamples(experiment:Experiment,annotations:Record<string,SampleMetadata>):SetupSample[] {
 const rows=new Map<string,SetupSample>()
 for(const record of experiment.raw_records??[]){
  const key=sampleKey(record.run_id,record.sample),row=rows.get(key)
  if(row)row.records.push(record)
  else rows.set(key,{key,run:record.run_id,name:record.sample,metadata:sampleAnnotation(annotations,record.run_id,record.sample),records:[record]})
 }
 return [...rows.values()]
}
export function sampleGroups(rows:SetupSample[]):SetupGroup[] {
 const groups=new Map<string,SetupGroup>()
 for(const row of rows){
  const m=row.metadata,key=JSON.stringify([row.run,m.condition,m.series,m.concentration_nm??null,m.timepoint,m.time_unit,m.role,m.cell_line??'',m.confluency??''])
  const group=groups.get(key)
  if(group)group.samples.push(row)
  else groups.set(key,{key,run:row.run,metadata:m,samples:[row]})
 }
 return [...groups.values()]
}
export const setupPrefix=(rows:SetupSample[])=>sharedPrefix(rows.filter(row=>row.metadata.role!=='technical_control'&&row.name!==UNASSIGNED).map(row=>row.name))
export const setupContext=(metadata:SampleMetadata)=>[metadata.cell_line,metadata.confluency].filter(Boolean).join(' · ')
export function treatmentLabel(metadata:SampleMetadata,prefix=''):string {
 let label=withoutPrefix(metadata.series||metadata.condition,prefix)
 label=label.replace(/(?<![a-z0-9.])-?\d+(?:\.\d+)?(?:e[+-]?\d+)?\s*(?:pM|nM|[uµμ]M|mM|M)(?![a-z0-9])/gi,'')
 const time=findTime(label)
 if(time)label=withoutTime(label,time)
 return label.replace(/^[\s_·-]+|[\s_·-]+$/g,'').replace(/_/g,' ')||'Samples'
}
export function controlChoices(rows:SetupSample[],prefix:string):ControlChoice[] {
 const choices=new Map<string,ControlChoice>()
 for(const row of rows.filter(row=>row.metadata.role!=='technical_control')){
  const m=row.metadata,label=treatmentLabel(m,prefix),time=m.timepoint==null?'':` · ${m.time_unit==='hour'?'Hour':'Day'} ${m.timepoint}`
  // One choice for all cell lines, as for all doses: each condition is then matched to the control of its own.
  const key=JSON.stringify([label,m.timepoint,m.time_unit]),choice=choices.get(key)
  if(choice)choice.samples.push(row.name)
  else choices.set(key,{key,label:label+time,samples:[row.name]})
 }
 return [...choices.values()]
}
export function suggestedBaselineSamples(rows:SetupSample[]):string[] {
 const biological=rows.filter(row=>row.metadata.role!=='technical_control')
 const zero=biological.filter(row=>row.metadata.timepoint===0)
 if(zero.length)return zero.map(row=>row.name)
 return biological.filter(row=>/scra?m?b/i.test(row.metadata.condition+' '+row.name)).map(row=>row.name)
}
export function missingSampleMeasurements(rows:SetupSample[],assays?:string[],exclusions:Record<string,string>={}):{sample:string;assays:string[]}[] {
 return rows.flatMap(row=>{
  const missing=(assays??[...new Set(row.records.map(record=>record.assay))]).filter(assay=>!row.records.some(record=>record.assay===assay&&record.ct!=null&&Number.isFinite(record.ct)&&record.status==='detected'&&!record.omit&&!exclusions[record.measurement_id??'']))
  return missing.length?[{sample:row.name,assays:missing}]:[]
 })
}
export function missingMeasurements(rows:SetupSample[],assays?:string[],exclusions:Record<string,string>={}):{assay:string;count:number}[] {
 const missing=new Map<string,number>()
 for(const row of missingSampleMeasurements(rows,assays,exclusions))for(const assay of row.assays)missing.set(assay,(missing.get(assay)??0)+1)
 return [...missing].map(([assay,count])=>({assay,count}))
}
