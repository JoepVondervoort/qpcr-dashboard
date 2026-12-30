/** The text under a published figure: what every mark means, against what, and how many cultures. */
import {SPREAD_NAME,showsSpread,spreadFrom,type ErrorBars,type Spread} from './errorBars'
import type {YScale} from './logScale'
import {OWN_CONTROL} from './comparisonOrder'

export type Count={label:string;n:number}
export type LegendFacts={gene:string;kind:'ct'|'expression';scale:YScale;bars:boolean;timed:boolean;counts:Count[];errorBars:ErrorBars;spread:Spread
 /** What 1× is; sameGroup when each condition is compared with the control in its own bracket. */
 control:string;sameGroup:boolean;pairs?:string[];references:string[];shared:string
 threshold:number|null;markers:string[];cautions:string[]
 /** The number of wells when these are not cultures: controls, or wells without a sample name. */
 wells?:number}

const MAX_EXCEPTIONS=3
const listed=(names:string[])=>names.length<2?names.join(''):`${names.slice(0,-1).join(', ')} and ${names.at(-1)}`
const cultures=(n:number)=>`${n} culture${n===1?'':'s'}`

/** n once, with the exceptions named; every n when there are many. */
export function culturesText(counts:Count[],timed:boolean):string {
 if(!counts.length)return ''
 const each=timed?'per time point':'per condition',values=counts.map(count=>count.n)
 const usual=[...new Set(values)].sort((a,b)=>values.filter(n=>n===b).length-values.filter(n=>n===a).length||b-a)[0]
 const other=counts.filter(count=>count.n!==usual)
 if(!other.length)return `n = ${cultures(usual)} ${each}.`
 if(other.length<=MAX_EXCEPTIONS)return `n = ${cultures(usual)} ${each}, except ${listed(other.map(count=>`${count.label} (n = ${count.n})`))}.`
 return `n = ${Math.min(...values)}–${Math.max(...values)} cultures ${each}: ${counts.map(count=>`${count.label} ${count.n}`).join(', ')}.`
}

/** What the error bars are, or why there are none. */
export function errorBarText(counts:number[],mode:ErrorBars,spread:string):string {
 const least=spreadFrom(mode)
 if(least==null||!counts.length)return ''
 const drawn=counts.filter(n=>showsSpread(n,mode)).length
 if(!drawn)return `No error bars: no condition has ${least} cultures.`
 return `Error bars: ${spread}${drawn<counts.length?`, only for conditions with at least ${least} cultures`:''}.`
}

function subject({kind,control,sameGroup,references}:LegendFacts):string {
 if(kind==='ct')return 'Raw Ct, not normalized; a lower Ct means more template.'
 const against=control===OWN_CONTROL?'the control of each condition':`${control}${sameGroup?' in the same group':''}`
 return `Fold change relative to ${against} (2^−ΔΔCt, assuming 100% amplification efficiency)${references.length?`, normalized to the mean Ct of ${listed(references)}`:''}.`
}

export function figureLegend(facts:LegendFacts):string {
 const {gene,kind,scale,bars,timed,counts,errorBars,spread,wells}=facts,log=kind==='expression'&&scale==='log2'
 const centre=log?'geometric mean':'mean'
 const marks=wells!=null?[`Each dot is one qPCR well (${wells} well${wells===1?'':'s'}).`]:[
  `Each dot is one culture (biological replicate), the mean of its qPCR wells${kind==='ct'?', which are the small dots':''}.`,
  `${bars&&kind==='expression'?'Bars':'Horizontal lines'}: ${centre}${bars&&kind==='expression'?`, starting at ${log?'1×':'0'}`:''}.`,errorBarText(counts.map(count=>count.n),errorBars,log?`geometric ${SPREAD_NAME[spread]} (×/÷)`:SPREAD_NAME[spread]),
  timed&&!bars?'Lines connect the means, not paired cultures.':'',culturesText(counts,timed)]
 return [`${gene}.`,subject(facts),...marks,
  kind==='expression'?'Dashed line: 1×, the control.':'',facts.threshold!=null?`Dotted line: ${facts.threshold}× effect threshold.`:'',log?'The y-axis is logarithmic (log₂).':'',
  facts.pairs?.length&&!facts.sameGroup?`Controls: ${facts.pairs.join('; ')}.`:'',facts.shared?`All conditions: ${facts.shared}.`:'',...facts.markers,
  facts.cautions.length?`[Check before use: ${facts.cautions.join('; ')}.]`:''].filter(Boolean).join(' ')
}
