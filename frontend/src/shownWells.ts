import type {RawRecord} from './types'
import {UNASSIGNED} from './sampleNumbering'

/**
 * The wells that figures show. Wells without a sample name stay visible until a sample of their run is named, so raw
 * data shows before there is a layout, for every type of experiment. From then on they are left out, as in the analysis.
 */
export function shownWells<T extends Pick<RawRecord,'run_id'|'sample'>>(records:T[],isTechnical:(record:T)=>boolean):T[] {
 const named=new Set(records.filter(record=>record.sample!==UNASSIGNED&&!isTechnical(record)).map(record=>record.run_id))
 return records.filter(record=>!isTechnical(record)&&!(record.sample===UNASSIGNED&&named.has(record.run_id)))
}
