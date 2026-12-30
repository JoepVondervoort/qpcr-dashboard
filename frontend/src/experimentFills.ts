import type {RawRecord,SampleMetadata} from './types'
import type {Presentation} from './presentation'
import {categoryFills} from './plateColors'
import {wellRows} from './plateCheck'
import {sampleAnnotation} from './plotData'

/** One color per condition and gene for the whole experiment, so every view and every run uses the same ones. */
export function experimentFills(records:RawRecord[],annotations:Record<string,SampleMetadata>,presentation:Presentation) {
 const rows=wellRows(records,annotations,{})
 const conditions=rows.filter(row=>row.role==='sample').map(row=>({group:row.group,series:sampleAnnotation(annotations,row.run,row.sample).series}))
 const distinct=[...new Map(conditions.map(condition=>[JSON.stringify([condition.group,condition.series]),condition])).values()]
 return categoryFills(distinct,[...new Set(rows.map(row=>row.assay))],presentation)
}
