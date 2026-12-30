import type {LayoutSuggestion,RawRecord,SampleMetadata} from './types'
import {sampleKey} from './plotData'
import {UNASSIGNED} from './sampleNumbering'

const NO_TEMPLATE='NTC',ALL_SAMPLES='All samples'
export type ReadSamples={records:RawRecord[];annotations:Record<string,SampleMetadata>;/** The plate patterns that name wells here. */used:LayoutSuggestion[]}

const numberOf=(name:string)=>name.match(/(\d+)$/)?.[1]??name
/** The same as after "Number the samples": one group, because the export says nothing about conditions. */
const annotation=(name:string):SampleMetadata=>({condition:name===NO_TEMPLATE?NO_TEMPLATE:ALL_SAMPLES,series:name===NO_TEMPLATE?NO_TEMPLATE:ALL_SAMPLES,timepoint:null,time_unit:'day',
 replicate:numberOf(name),role:name===NO_TEMPLATE?'technical_control':'biological'})

/**
 * The records with the sample numbers that the workbench reads from the plate, for figures only: nothing is saved.
 * A name from the scientist is never replaced.
 */
export function readSamples(records:RawRecord[],annotations:Record<string,SampleMetadata>,suggestions:LayoutSuggestion[]):ReadSamples {
 if(!suggestions.length)return {records,annotations,used:[]}
 const suggestionFor=(record:RawRecord)=>suggestions.find(item=>item.run_id===record.run_id&&(item.plate??null)===(record.plate??null))
 const named=records.map(record=>{
  const suggestion=suggestionFor(record),name=suggestion?.wells[record.well]
  return name&&(record.sample===UNASSIGNED||suggestion.kind==='placeholder')?{...record,sample:name}:record
 })
 const changed=named.filter((record,index)=>record!==records[index])
 const read=Object.fromEntries(changed.map(record=>[sampleKey(record.run_id,record.sample),annotation(record.sample)]))
 return {records:named,annotations:{...annotations,...read},used:suggestions.filter(item=>changed.some(record=>suggestionFor(record)===item))}
}
