import type {AnalysisResult,SampleMetadata} from './types'

const dosePattern=()=>/(?<![a-z0-9.])(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(pM|nM|[uµμ]M|mM|M)(?![a-z0-9])/gi
const scales:Record<string,number>={pm:.001,nm:1,um:1000,'µm':1000,'μm':1000,mm:1e6,m:1e9}
export function inferConcentration(text:string):number|null {
 const values=[...new Set([...text.matchAll(dosePattern())].map(m=>Number((Number(m[1])*scales[m[2].toLowerCase()]).toPrecision(12))))]
 return values.length===1&&Number.isFinite(values[0])&&values[0]>=0?values[0]:null
}
export const concentrationLabel=(value:number)=>`${value} nM`
export const hasConcentration=(text:string)=>dosePattern().test(text)
export function withConcentration(label:string,value:number|null|undefined):string {
 if(value==null||inferConcentration(label)===value||label.endsWith(` · ${concentrationLabel(value)}`))return label
 return [...label.matchAll(dosePattern())].length===1?label.replace(dosePattern(),concentrationLabel(value)):`${label} · ${concentrationLabel(value)}`
}
export function sampleConcentration(name:string,metadata:Partial<SampleMetadata>):number|null {
 return metadata.concentration_nm!==undefined?metadata.concentration_nm:inferConcentration(name)
}
export function analysisStale(result:AnalysisResult,revision:number):boolean {
 return result.context_revision!==revision||Boolean(result.requires_concentration_review||result.requires_context_review)
}
