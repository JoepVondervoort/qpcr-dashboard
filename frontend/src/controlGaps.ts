/**
 * Control cultures without a Ct. A reference gene needs one in every control culture that is used, so the scientist
 * decides: exclude those wells, and the control rests on its other cultures, or choose other genes or controls.
 */
import {controlLabel,controlSets,type ComparisonControls,type ConditionRow} from './comparisonControls'
import type {Exclusions,WellMeasurement} from './excludedWells'
import type {SetupSample} from './setupSamples'

/** `excluded`: no Ct is left because the scientist excluded wells. `absent`: never measured in this culture. */
export type GeneState='measured'|'missing'|'excluded'|'absent'
/**
 * `left` of `total` control cultures still have a Ct for the gene and every reference gene. `wells` is empty when there is nothing to exclude.
 * `later`: as it is, the calculation looks for a later time point for this target (see resolve_baseline in the backend).
 */
export type ControlGap={key:string;assay:string;reference:boolean;control:string;samples:string[];wells:WellMeasurement[];left:number;total:number;later:boolean}

const isExcluded=(record:SetupSample['records'][number],exclusions:Exclusions)=>Object.hasOwn(exclusions,record.measurement_id??'')
export function geneState(row:SetupSample,assay:string,exclusions:Exclusions):GeneState {
 const records=row.records.filter(record=>record.assay===assay)
 if(!records.length)return 'absent'
 if(records.some(record=>record.ct!=null&&Number.isFinite(record.ct)&&record.status==='detected'&&!record.omit&&!isExcluded(record,exclusions)))return 'measured'
 return records.every(record=>record.omit||isExcluded(record,exclusions))&&records.some(record=>isExcluded(record,exclusions))?'excluded':'missing'
}

/** The wells to exclude, or none when that would not settle it for every one of these cultures. */
function wellsToExclude(rows:SetupSample[],assay:string,exclusions:Exclusions):WellMeasurement[] {
 const perCulture=rows.map(row=>row.records.filter(record=>record.assay===assay&&record.measurement_id&&!isExcluded(record,exclusions)).map(record=>({id:record.measurement_id!,well:record.well,plate:record.plate})))
 return perCulture.every(wells=>wells.length>0)?perCulture.flat():[]
}

/** Whether something was sampled after every one of these controls, so that a later day could define 1× instead. */
function hasLaterTime(rows:SetupSample[],everyone:SetupSample[]):boolean {
 const times=rows.map(row=>row.metadata.timepoint),units=new Set(rows.map(row=>row.metadata.time_unit))
 if(units.size!==1||times.some(time=>time==null))return false
 const start=Math.max(...times.map(Number))
 return everyone.some(row=>row.metadata.timepoint!=null&&units.has(row.metadata.time_unit)&&row.metadata.timepoint>start)
}

function gapsOf(rows:SetupSample[],everyone:SetupSample[],control:string,references:string[],targets:string[],exclusions:Exclusions):ControlGap[] {
 const state=(row:SetupSample,assay:string)=>geneState(row,assay,exclusions),names=(found:SetupSample[])=>found.map(row=>row.name)
 const gap=(assay:string,reference:boolean,missing:SetupSample[],left:number,later=false):ControlGap=>
  ({key:JSON.stringify([assay,names(rows)]),assay,reference,control,samples:names(missing),wells:wellsToExclude(missing,assay,exclusions),left,total:rows.length,later})
 // A culture that lost a reference gene by choice no longer counts for any gene.
 const used=rows.filter(row=>references.every(assay=>state(row,assay)!=='excluded'))
 if(rows.length&&!used.length){const lost=references.find(assay=>rows.some(row=>state(row,assay)==='excluded'))!;return [gap(lost,true,rows.filter(row=>state(row,lost)==='excluded'),0)]}
 const complete=used.filter(row=>references.every(assay=>state(row,assay)==='measured'))
 return [...references.flatMap(assay=>{const missing=used.filter(row=>state(row,assay)!=='measured');return missing.length?[gap(assay,true,missing,complete.length)]:[]}),
  ...targets.flatMap(assay=>{
   const having=(...wanted:GeneState[])=>complete.filter(row=>wanted.includes(state(row,assay)))
   const missing=having('missing','absent'),left=having('measured').length,out=having('excluded')
   // Like the calculation: one failed culture among more that worked stops the gene, otherwise a later time point may define 1×.
   if(left)return missing.length?[gap(assay,false,missing,left,left<=missing.length&&hasLaterTime(complete,everyone))]:[]
   // Off in every control culture is a finding about the gene, not a failed well; excluded in all of them is a choice to look at again.
   return out.length?[gap(assay,false,out,0,hasLaterTime(complete,everyone))]:[]})]
}

/** What the scientist still has to decide, once per control: conditions that share one are not asked twice. */
export function controlGaps(conditions:ConditionRow[],controls:ComparisonControls,references:string[],targets:string[],exclusions:Exclusions={}):ControlGap[] {
 const everyone=conditions.flatMap(row=>row.rows),byName=new Map(everyone.map(row=>[row.name,row])),sets=controlSets(Object.values(controls))
 return sets.flatMap(names=>gapsOf(names.flatMap(name=>byName.get(name)??[]),everyone,controlLabel(names,conditions),references,targets,exclusions))
}
/** A target that fails in a control culture costs only that gene; a reference gene costs every gene that is compared with this control, so that is settled first. */
export const stopsCalculation=(gap:ControlGap)=>gap.reference

export type CoverageNotes={missing:{assay:string;count:number}[];excluded:{assay:string;count:number}[];/** No culture has every reference gene. */noResult:boolean}
export function coverageNotes(rows:SetupSample[],assays:string[],references:string[],exclusions:Exclusions={}):CoverageNotes {
 const counted=(wanted:(state:GeneState)=>boolean)=>assays.flatMap(assay=>{const count=rows.filter(row=>wanted(geneState(row,assay,exclusions))).length;return count?[{assay,count}]:[]})
 return {missing:counted(state=>state==='missing'||state==='absent'),excluded:counted(state=>state==='excluded'),
  noResult:rows.length>0&&!rows.some(row=>references.every(assay=>geneState(row,assay,exclusions)==='measured'))}
}
