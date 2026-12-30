/** What the error bars of a figure show, and from how many cultures. */
import {sampleSD} from './plotData'

/** sd: how much the cultures differ. sem: how precisely their mean is known, SD ÷ √n. */
export const SPREADS=['sd','sem'] as const
export type Spread=typeof SPREADS[number]
export const SPREAD_NAME:Record<Spread,string>={sd:'SD',sem:'SEM'}
/** auto: the spread of one or two cultures says little about a condition, so it is drawn from three. */
export const ERROR_BARS=['auto','always','never'] as const
export type ErrorBars=typeof ERROR_BARS[number]
export type ErrorBarStyle={errorBars:ErrorBars;spread:Spread}

export const MIN_SPREAD_N=3
/** The fewest cultures that get error bars; null when there are none at all. */
export const spreadFrom=(mode:ErrorBars):number|null=>mode==='never'?null:mode==='always'?2:MIN_SPREAD_N
export const showsSpread=(n:number,mode:ErrorBars)=>n>=(spreadFrom(mode)??Infinity)

/** The values of one condition's mean and error bars that are really drawn: hidden error bars take no room. */
export const drawnExtent=({n,mean,lower,upper}:{n:number;mean:number|null;lower:number|null;upper:number|null},mode:ErrorBars):number[]=>mean==null?[]:lower!=null&&upper!=null&&showsSpread(n,mode)?[lower,mean,upper]:[mean]
/** Whether some condition has two cultures, and therefore no error bars until the scientist asks for them. */
export const holdsBackTwo=(counts:number[],mode:ErrorBars)=>mode==='auto'&&counts.includes(MIN_SPREAD_N-1)
export const withTwo=<T extends ErrorBarStyle>(style:T):T=>style.errorBars==='auto'?{...style,errorBars:'always'}:style

export function spreadOf(values:number[],spread:Spread):number|null {
 const sd=sampleSD(values)
 return sd==null?null:spread==='sem'?sd/Math.sqrt(values.length):sd
}

/** The one choice beside the figure; from how many cultures is a setting of its own. */
export const ERROR_BAR_CHOICES=[...SPREADS,'none'] as const
export type ErrorBarChoice=typeof ERROR_BAR_CHOICES[number]
export const errorBarChoice=({errorBars,spread}:ErrorBarStyle):ErrorBarChoice=>errorBars==='never'?'none':spread
export function withErrorBars<T extends ErrorBarStyle>(style:T,choice:ErrorBarChoice):T {
 return choice==='none'?{...style,errorBars:'never'}:{...style,spread:choice,errorBars:style.errorBars==='never'?'auto':style.errorBars}
}
