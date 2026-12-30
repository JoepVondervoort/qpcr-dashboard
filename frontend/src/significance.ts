/** How a p-value is written in a figure, and the sentence that explains it. */
import type {Evidence} from './resultEvidence'

export type Significance='p'|'stars'|'none'
export const SIGNIFICANCE_CHOICES:Record<Significance,string>={p:'Exact values',stars:'Stars',none:'None'}
export const TEST_NAME:Record<string,string>={welch:'Welch’s t-test',paired:'Paired t-test'}

const ALPHA=.05
/** Room above the highest condition for its p-value on a log₂ axis, in doublings. */
export const MARK_ROOM=.9
export const ALPHA_TEXT='adjusted p < 0.05'
export const STAR_KEY='* p < 0.05, ** p < 0.01, *** p < 0.001, ns: p ≥ 0.05'
export const stars=(p:number)=>p<.001?'***':p<.01?'**':p<ALPHA?'*':'ns'

/** Two digits are enough to read, except where rounding would put the value on the other side of 0.05. */
export function shortP(p:number):string {
 if(p<.001)return '< 0.001'
 const written=(digits:number)=>p<.1?p.toPrecision(digits):p.toFixed(digits)
 return [2,3,4].map(written).find(text=>(Number(text)<ALPHA)===(p<ALPHA)&&(p===ALPHA||Number(text)!==ALPHA))??written(6)
}

/** Approximate width of text in the units of the drawing. */
const width=(text:string,size:number)=>text.length*size*.56
/** The most exact mark that fits above one condition. */
export function markText(p:number,choice:Significance,room:number,size:number):string {
 if(choice==='none')return ''
 const value=shortP(p),full=value.startsWith('<')?`p ${value}`:`p = ${value}`
 return choice==='stars'?stars(p):[full,value.replace(' ','')].find(text=>width(text,size)<=room)??stars(p)
}
/** The part of its condition's width that a mark may take: more when no neighbour has a mark. */
export function markShare(categories:string[],marked:Set<string>,series:number):number {
 return series>1||categories.some((key,i)=>i>0&&marked.has(key)&&marked.has(categories[i-1]))?1:1.2
}
export const isStars=(mark:string)=>/^(\*+|ns)$/.test(mark)

/** One explanation for every comparison is said once; different ones belong to their own row. */
export const sharedReason=(reasons:string[])=>reasons.length>1&&new Set(reasons).size===1?reasons[0]:''

const against=(method:string)=>method==='paired'?'the control culture of the same replicate':'the control'
/** The marks as drawn, with the tests they come from. */
export function significanceLegend(entries:Evidence[],marks:string[]):string {
 if(!marks.length)return ''
 const tests=[...new Set(entries.map(({method,corrected})=>`${TEST_NAME[method]??method} on ΔCt against ${against(method)}, two-sided${corrected>1?`, Holm-corrected for ${corrected} comparisons`:''}${method==='welch'?'; all cultures come from one experiment':''}`))].join('. ')
 return `${marks.some(isStars)?`${STAR_KEY}. `:'P-values: '}${tests}.`
}
