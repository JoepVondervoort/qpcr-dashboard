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
 if(value==null||inferConcentration(label)===value)return label
 return [...label.matchAll(dosePattern())].length===1?label.replace(dosePattern(),concentrationLabel(value)):`${label} · ${concentrationLabel(value)}`
}
export function sampleConcentration(name:string,metadata:Partial<SampleMetadata>):number|null {
 return metadata.concentration_nm!==undefined?metadata.concentration_nm:inferConcentration(name)
}
export function concentrationSetup(samples:string[],baselines:string[],metadata:(sample:string)=>SampleMetadata) {
 const doses=new Map(samples.map(name=>[name,sampleConcentration(name,metadata(name))]))
 const values=[...new Set([...doses.values()].filter((value):value is number=>value!=null))].sort((a,b)=>a-b)
 const groups=values.map(value=>({value,samples:samples.filter(name=>doses.get(name)===value),controls:baselines.filter(name=>doses.get(name)===value)}))
 const explicit=samples.some(name=>hasConcentration(name)||hasConcentration(metadata(name).condition))
 const missing=values.length||explicit?samples.filter(name=>doses.get(name)==null):[]
 const issues=missing.length?[`Set the concentration in Check samples for ${missing.length} sample(s), or exclude them. Every sample needs controls at the same concentration.`]:[]
 const unmatched=groups.filter(group=>!group.controls.length)
 if(unmatched.length)issues.push(`Select baseline controls at ${unmatched.map(group=>concentrationLabel(group.value)).join(', ')}. Different concentrations cannot share a pooled baseline.`)
 return {groups,missing,issues}
}
export function analysisStale(result:AnalysisResult,revision:number):boolean {
 return result.context_revision!==revision||Boolean(result.requires_concentration_review)
}
