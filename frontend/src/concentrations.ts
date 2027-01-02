import type {AnalysisResult,SampleMetadata} from './types'
import {commaReadings} from './commaNumbers'

// Mirrors backend/qpcr_engine/concentrations.py; tests/doseNames.json holds both to the same answers.
// Numbers joined by commas are taken together, also right behind a letter or a point ("p21,50 nM"): commaNumbers decides what the comma means.
const dosePattern=()=>/(?<!\d,)(?<!\d,-)(?:(?<![a-z0-9.])|(?<=[a-z.])(?=\d+(?:\.\d+)?,-?\d))(-?\d+(?:\.\d+)?(?:,-?\d+(?:\.\d+)?)*(?:e[+-]?\d+)?)\s*(pM|nM|[uµμ]M|mM|M)(?![a-z0-9])/gi
const scales:Record<string,number>={pm:.001,nm:1,um:1000,'µm':1000,'μm':1000,mm:1e6,m:1e9}
const addedDoses=()=>/ ?· (\d+(?:\.\d+)?(?:e[+-]?\d+)?) nM(?= · |$)/g

/** What a dose in a name means in nM; null for `clear` when its comma can mean several things. `last` is the number after its last comma. */
type Readings={clear:number|null;last:number|null}
function readings(match:RegExpMatchArray):Readings {
 const nm=(value:number)=>Number((value*scales[match[2].toLowerCase()]).toPrecision(12))
 if(!match[1].includes(','))return {clear:nm(Number(match[1])),last:null}
 const {clear,alone}=commaReadings(match[1],match.input!.slice(0,match.index))
 return {clear:clear==null?null:nm(clear),last:nm(alone)}
}
const dosesIn=(text:string)=>[...text.matchAll(dosePattern())]

export function inferConcentration(text:string):number|null {
 const values=[...new Set(dosesIn(text).map(match=>readings(match).clear))]
 return values.length===1&&values[0]!=null&&Number.isFinite(values[0])&&values[0]>=0?values[0]:null
}
export const concentrationLabel=(value:number)=>`${value} nM`
export const hasConcentration=(text:string)=>dosePattern().test(text)
/** The name without its doses. One that can be read in more than one way stays: its number may belong to the name. */
export const withoutConcentration=(text:string)=>dosesIn(text).reduceRight((left,match)=>readings(match).clear==null?left:left.slice(0,match.index)+left.slice(match.index!+match[0].length),text)
export function withConcentration(label:string,value:number|null|undefined):string {
 if(value==null||inferConcentration(label)===value||label.endsWith(` · ${concentrationLabel(value)}`))return label
 const found=dosesIn(label)
 if(found.some(match=>match[1].includes(','))){
  // A name with a comma stays as it was typed: rewriting it could give two conditions the same name.
  if([...label.matchAll(addedDoses())].some(added=>Number(added[1])===value))return label
  const name=label.replace(addedDoses(),''),doses=dosesIn(name).map(readings)
  return inferConcentration(name)===value||doses.length===1&&doses[0].clear==null&&doses[0].last===value?name:`${name} · ${concentrationLabel(value)}`
 }
 return found.length===1?label.replace(dosePattern(),concentrationLabel(value)):`${label} · ${concentrationLabel(value)}`
}
/** The name and the dose that withConcentration put behind it: "LNP4_24h", " · 50 nM". */
export function splitAddedDose(label:string):[string,string] {
 const added=label.match(/ · \d+(?:\.\d+)?(?:e[+-]?\d+)? nM$/)
 return added?[label.slice(0,added.index),added[0]]:[label,'']
}
export function sampleConcentration(name:string,metadata:Partial<SampleMetadata>):number|null {
 return metadata.concentration_nm!==undefined?metadata.concentration_nm:inferConcentration(name)
}
export function analysisStale(result:AnalysisResult,revision:number):boolean {
 return result.context_revision!==revision||Boolean(result.requires_concentration_review||result.requires_context_review||result.requires_dose_review||result.requires_time_review)
}
