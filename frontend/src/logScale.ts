import {mean} from './plotData'
import {spreadOf,type Spread} from './errorBars'

export type YScale='linear'|'log2'
export type FoldSummary={center:number;upper:number;lower:number;/** SD or SEM, on the scale of the axis: of log2 fold changes on a log axis. */spread:number|null}

const MAX_LOG_TICKS=9
/** Between two powers of two: 0.75×, 1.5×, 3×. Labelled while the axis spans at most this many doublings; lower ones (0.375×) are not round. */
const HALFWAY=Math.log2(1.5),LOWEST_HALFWAY=Math.log2(.75),MAX_HALFWAY_SPAN=2.6

/**
 * Powers of two, with the round fold changes halfway (0.75×, 1.5×) on a narrow axis. Steps widen so a wide
 * range stays readable; a range without any of these falls back to labelling its two ends.
 */
export function log2AxisTicks(low:number,high:number,requestedStep?:number|null):number[] {
 const span=Math.max(1,high-low)
 const step=requestedStep&&requestedStep>0?Math.max(1,Math.round(requestedStep)):Math.max(1,Math.ceil(span/(MAX_LOG_TICKS-1)))
 const first=Math.ceil((low-1e-9)/step)*step
 const ticks=Array.from({length:Math.max(0,Math.floor((high-first)/step+1e-9)+1)},(_,i)=>first+i*step)
 const halfway=!requestedStep&&high-low<=MAX_HALFWAY_SPAN?Array.from({length:Math.ceil(high)-Math.floor(low)+1},(_,i)=>Math.floor(low)-1+i+HALFWAY).filter(tick=>tick>=Math.max(low,LOWEST_HALFWAY)-1e-9&&tick<=high+1e-9):[]
 const all=[...ticks,...halfway].sort((a,b)=>a-b)
 return all.length>=2?all:[...new Set([low,...all,high])].sort((a,b)=>a-b)
}

/** Number of ticks a log2 axis would draw for fold-change limits and a step in doublings. */
export function log2TickCount(min:number,max:number,step:number):number {return Math.log2(max/min)/Math.max(1,Math.round(step))}

const MIN_PAD=0.12,PAD_SHARE=0.06

/**
 * Log2 limits that hug positive fold changes: 1x is always inside, at least two powers of two
 * are labelled, and the data get a small margin instead of an empty doubling.
 */
export function log2Domain(values:number[],headroom=0):[number,number] {
 const logs=values.filter(value=>Number.isFinite(value)&&value>0).map(Math.log2)
 let low=Math.min(0,...logs),high=Math.max(0,...logs)
 // Only 1x is labelled: add the next doubling on the side the data lean towards (both when flat).
 if(high<1&&low>-1){if(high>-low)high=1;else if(-low>high)low=-1;else{low=-1;high=1}}
 const pad=Math.max(MIN_PAD,PAD_SHARE*(high-low))
 return [low-pad,high+pad+headroom]
}

const SMALLEST_DECIMAL=-3
/** Fold-change label for a log2 tick: 2×, 0.5×, 0.125×, then 1/16×; other values keep two significant figures. */
export function foldTickLabel(log2Value:number):string {
 const whole=Math.round(log2Value)
 if(Math.abs(log2Value-whole)>1e-9)return `${Number((2**log2Value).toPrecision(2))}×`
 return whole<SMALLEST_DECIMAL?`1/${2**-whole}×`:`${2**whole}×`
}

/**
 * Centre and whiskers for biological fold changes. On a log2 axis this is the geometric
 * mean ×/÷ geometric SD (mean ± SD of log2 fold change); on a linear axis, mean ± SD clipped at 0.
 * With spread "sem" the SEM takes the place of the SD.
 */
export function foldSummary(values:number[],scale:YScale,spread:Spread='sd'):FoldSummary|null {
 const usable=scale==='log2'?values.filter(value=>value>0):values
 if(!usable.length)return null
 const placed=scale==='log2'?usable.map(Math.log2):usable,middle=mean(placed)!,reach=spreadOf(placed,spread)
 const [upper,lower]=[middle+(reach??0),middle-(reach??0)]
 return scale==='log2'?{center:2**middle,spread:reach,upper:2**upper,lower:2**lower}:{center:middle,spread:reach,upper,lower:Math.max(0,lower)}
}
