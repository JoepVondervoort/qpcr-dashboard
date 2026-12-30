/** What replicate 1 shares across conditions: the one question that decides the significance test (backend: significance.py). */
import type {AnalysisResult,ExperimentDesign,SampleMetadata} from './types'

export type Answer='independent'|'paired'|'none'
export type Culture={name:string;replicate:string;unit:string}
/** One condition and the control it is compared with. */
export type Compared={condition:string;own:Culture[];controls:Culture[]}
type Annotation=(run:string,sample:string)=>Pick<SampleMetadata,'replicate'|'biological_unit_id'>

export const ANSWERS:{value:Answer;label:string;detail:string}[]=[
 {value:'independent',label:'Nothing specific: all cultures come from one batch',detail:'Welch’s t-test. The p-value is about this one experiment.'},
 {value:'paired',label:'The same day, passage or donor',detail:'Paired t-test: each culture is compared with the control culture of the same replicate.'},
 {value:'none',label:'Something else, or no test',detail:'Fold changes only, without p-values.'},
]
export const EMPTY_DESIGN:ExperimentDesign={time_origin:'',design_type:'unknown',experimental_unit:'',confirmed:false,reference_validation_note:'',efficiency_note:''}
const METHOD:Record<Answer,string>={independent:'welch',paired:'paired',none:'descriptive'}
const TEST:Record<Answer,string>={independent:'Welch’s t-test, Holm-corrected',paired:'Paired t-test, Holm-corrected',none:'No significance test'}
export const testOf=(answer:Answer)=>TEST[answer]

/** The answer on record, or the suggested one when nobody answered yet. */
export function answerOf(design?:Pick<ExperimentDesign,'design_type'>):Answer {
 const type=design?.design_type??'unknown'
 return type==='unknown'||type==='independent'?'independent':type==='paired'?'paired':'none'
}
export const isAnswered=(design?:Pick<ExperimentDesign,'design_type'|'confirmed'>)=>Boolean(design?.confirmed&&design.design_type!=='unknown')
/** The design with this answer. Another answer than the saved one is only confirmed by "This is correct". */
export function withAnswer(design:ExperimentDesign,saved:ExperimentDesign,answer:Answer):ExperimentDesign {
 const {design_type,confirmed}=answerOf(saved)===answer?saved:{design_type:answer,confirmed:false}
 return {...design,design_type,confirmed}
}
/** Edits that change nothing are no edits. */
export const editedDesign=(design:ExperimentDesign,saved:ExperimentDesign)=>(Object.keys(EMPTY_DESIGN) as (keyof ExperimentDesign)[]).some(key=>design[key]!==saved[key])?design:null
/** Whether saved results were calculated with another test than this answer leads to. */
export const needsOtherTest=(results:Pick<AnalysisResult,'statistics'>[],answer:Answer)=>results.some(({statistics})=>Boolean(statistics?.comparisons.length)&&statistics!.method!==METHOD[answer])

const clean=(text:string)=>text.trim().toLowerCase()
const listed=(names:string[])=>names.length<2?names.join(''):`${names.slice(0,-1).join(', ')} and ${names.at(-1)}`

export type Pairing={pairs:[string,string][];unpaired:string[];/** Why there can be no paired test. */problem?:string}
/** Partners share the biological unit when it is filled in, otherwise the replicate number. */
export function pairing(own:Culture[],controls:Culture[]):Pairing {
 const all=[...own,...controls],byUnit=all.some(culture=>clean(culture.unit))
 const none=(problem:string):Pairing=>({pairs:[],unpaired:[],problem})
 if(byUnit&&!all.every(culture=>clean(culture.unit)))return none('Some cultures have a biological unit and others do not. Fill it in for all of them, or for none.')
 const keyOf=(culture:Culture)=>clean(byUnit?culture.unit:culture.replicate),nameless=all.filter(culture=>!keyOf(culture)).map(culture=>culture.name)
 if(nameless.length)return none(`${listed(nameless)} ${nameless.length===1?'has':'have'} no replicate number. Fill it in under Check samples.`)
 const double=[own,controls].flatMap(cultures=>cultures.filter((culture,i)=>cultures.findIndex(other=>keyOf(other)===keyOf(culture))!==i))[0]
 if(double)return none(`One condition has ${byUnit?`biological unit ${double.unit.trim()}`:`replicate ${double.replicate.trim()}`} more than once.`)
 const pairs=own.flatMap(culture=>{const partner=controls.find(other=>keyOf(other)===keyOf(culture));return partner?[[culture.name,partner.name] as [string,string]]:[]})
 const matched=new Set(pairs.flat()),unpaired=all.map(culture=>culture.name).filter(name=>!matched.has(name))
 return {pairs,unpaired,...(pairs.length<2?{problem:'A paired test needs at least two pairs.'}:{})}
}

const cultureOf=(run:string,name:string,annotation:Annotation):Culture=>{const {replicate,biological_unit_id}=annotation(run,name);return {name,replicate:replicate??'',unit:biological_unit_id??''}}

/** Every comparison in saved results, once for all genes of a run. */
export function comparedInResults(results:AnalysisResult[],annotation:Annotation):Compared[] {
 const found=new Map<string,Compared>()
 for(const {run_id,sample_groups,statistics} of results)for(const {condition,baseline_samples=[]} of statistics?.comparisons??[]){
  const key=JSON.stringify([run_id,condition]),cultures=(names:string[])=>names.map(name=>cultureOf(run_id,name,annotation))
  if(!found.has(key))found.set(key,{condition,own:cultures(Object.keys(sample_groups??{}).filter(name=>sample_groups![name]===condition)),controls:cultures(baseline_samples)})
 }
 return [...found.values()]
}

/** The comparisons as they are being set up; a condition that is its own control is not compared. */
export function comparedInSetup(conditions:{condition:string;samples:string[]}[],controls:Record<string,string[]>,run:string,annotation:Annotation):Compared[] {
 const cultures=(names:string[])=>names.map(name=>cultureOf(run,name,annotation))
 return conditions.filter(row=>controls[row.condition]?.length&&!controls[row.condition].some(name=>row.samples.includes(name)))
  .map(row=>({condition:row.condition,own:cultures(row.samples),controls:cultures(controls[row.condition])}))
}

export function culturesText(compared:Compared[]):string {
 const counts=compared.flatMap(({own,controls})=>[own.length,controls.length]),low=Math.min(...counts),high=Math.max(...counts)
 return counts.length?`${low===high?low:`${low}–${high}`} culture${high===1?'':'s'} per condition`:''
}
