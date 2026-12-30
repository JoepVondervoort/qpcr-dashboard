import type {ReactNode} from 'react'
import type {YScale} from './logScale'
import {SPREAD_NAME,spreadFrom,type ErrorBarStyle} from './errorBars'
import {STAR_KEY,type Significance} from './significance'
import type {CtDots} from './ctDots'

type Props={/** What one dot of these figures is, in words; always visible. */meaning:string;dots:CtDots;series:string[];colorOf:(series:string)=>string|null;labelFor:(label:string)=>string;kind:'ct'|'expression';scale:YScale;bars:boolean;/** How p-values are written, when there are any. */significance?:Significance;control:string;
 /** The wells have no sample names yet: no cultures, means or n to explain. */
 unnamed?:boolean;
 /** Which condition is compared with which control, when the axis can only say "own control". */
 pairs?:string[];
 /** Figures with time points have a line per series; without them the conditions stand on the axis. */
 timed:boolean;/** What every condition has in common, said here once. */shared?:string;errorBars:ErrorBarStyle;timeUnit?:'day'|'hour';children?:ReactNode}

/** The dots themselves, as large as they stand for a culture or a well. */
const DotSizes=({dots}:{dots:CtDots})=><span className="dot-sizes" aria-hidden="true">{dots!=='wells'&&<i/>}{dots!=='cultures'&&<i data-small="true"/>}</span>

/** One legend and one key for a grid of figure panels, so each panel can show data only. */
export function FigureGridHeader({meaning,dots,series,colorOf,labelFor,kind,scale,bars,significance='none',control,unnamed=false,pairs=[],timed,shared='',errorBars,timeUnit,children}:Props) {
 const log=kind==='expression'&&scale==='log2',unit=timeUnit==='hour'?'hours':'days'
 const axis=kind==='ct'?'Y: Ct in cycles':`Y: fold change vs ${control}${log?' (log₂ scale)':''}`
 const least=spreadFrom(errorBars.errorBars),spread=SPREAD_NAME[errorBars.spread]
 const centre=unnamed?'':`${bars?`Bar from ${log?'1×':'0'}`:'Line'}: ${log?'geometric mean':'mean'}${kind==='ct'?' of the cultures':''}${least==null?'':`${log?', whiskers ×/÷':' ±'} ${spread} (from ${least} cultures)`}`
 const words=[meaning,centre,kind==='ct'&&!unnamed&&dots!=='cultures'?'n counts cultures, not wells':''].filter(Boolean).join('. ')+'.'
 const key=[unnamed?'':'n: the number of cultures',kind==='expression'?'dashed line: 1×, the control':'',significance==='none'?'':`${significance==='p'?'number above a condition: p-value':'stars above a condition: p-value'} against the control, Holm-corrected (${significance==='p'?'stars where a number does not fit: ':''}${STAR_KEY})`].filter(Boolean).join(' · ')
 const controls=kind==='expression'&&pairs.length>0&&<p className="grid-key">Controls: {pairs.join(' · ')}</p>
 return <div className="figure-grid-header">
  {(timed||series.length>1)&&<ul className="grid-legend" aria-label="Series in these figures">{series.map(label=>{const color=colorOf(label);return <li key={label}>{color&&<i style={{background:color}} aria-hidden="true"/>}{labelFor(label)}</li>})}</ul>}
  <p className="grid-dots"><DotSizes dots={dots}/>{words}</p>
  <details className="grid-reading-guide"><summary>{axis}{timeUnit?` · time in ${unit}`:''} · Reading guide</summary><p className="grid-key">{key&&`${key} · `}export a panel for its full legend</p>{controls}{children}</details>
  {shared&&<p className="grid-shared">All conditions: <strong>{shared}</strong></p>}
  <div className="print-only grid-print-key"><p className="grid-key">{axis}{timeUnit?` · X: time in ${unit}`:''}{key&&` · ${key}`}</p>{controls}{children}</div>
 </div>
}
