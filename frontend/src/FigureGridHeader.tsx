import type {ReactNode} from 'react'
import type {YScale} from './logScale'
import {SPREAD_NAME,spreadFrom,type ErrorBarStyle} from './errorBars'
import {STAR_KEY,type Significance} from './significance'

type Props={series:string[];colorOf:(series:string)=>string|null;labelFor:(label:string)=>string;kind:'ct'|'expression';scale:YScale;bars:boolean;/** How p-values are written, when there are any. */significance?:Significance;control:string;
 /** The wells have no sample names yet: no cultures, means or n to explain. */
 unnamed?:boolean;
 /** Which condition is compared with which control, when the axis can only say "own control". */
 pairs?:string[];
 /** Figures with time points have a line per series; without them the conditions stand on the axis. */
 timed:boolean;/** What every condition has in common, said here once. */shared?:string;errorBars:ErrorBarStyle;timeUnit?:'day'|'hour';children?:ReactNode}

/** One legend and one key for a grid of figure panels, so each panel can show data only. */
export function FigureGridHeader({series,colorOf,labelFor,kind,scale,bars,significance='none',control,unnamed=false,pairs=[],timed,shared='',errorBars,timeUnit,children}:Props) {
 const log=kind==='expression'&&scale==='log2',unit=timeUnit==='hour'?'hours':'days'
 const axis=kind==='ct'?'Y: Ct (cycles)':`Y: fold change vs ${control}${log?' (log₂ scale)':''}`
 const least=spreadFrom(errorBars.errorBars),spread=SPREAD_NAME[errorBars.spread]
 const key=unnamed?'small dot: one qPCR well; no mean or n, because the wells have no sample name yet':[`dot: one culture${kind==='ct'?', with its qPCR wells as small dots':''}`,`${bars?`bar from ${log?'1×':'0'}`:'line'}: ${log?'geometric mean':'mean'}${least==null?'':`, whiskers ${log?'×/÷':'±'} ${spread} (from ${least} cultures)`}`,
  kind==='expression'?`dashed line: 1×, the control`:'',significance==='none'?'':`${significance==='p'?'number above a condition: p-value':'stars above a condition: p-value'} against the control, Holm-corrected (${significance==='p'?'stars where a number does not fit: ':''}${STAR_KEY})`].filter(Boolean).join(' · ')
 const controls=kind==='expression'&&pairs.length>0&&<p className="grid-key">Controls: {pairs.join(' · ')}</p>
 return <div className="figure-grid-header">
  {(timed||series.length>1)&&<ul className="grid-legend" aria-label="Series in these figures">{series.map(label=>{const color=colorOf(label);return <li key={label}>{color&&<i style={{background:color}} aria-hidden="true"/>}{labelFor(label)}</li>})}</ul>}
  {shared&&<p className="grid-shared">All conditions: <strong>{shared}</strong></p>}
  <details className="grid-reading-guide"><summary>{axis}{timeUnit?` · time in ${unit}`:''} · Reading guide</summary><p className="grid-key">{key} · export a panel for its full legend</p>{controls}{children}</details>
  <div className="print-only grid-print-key"><p className="grid-key">{axis}{timeUnit?` · X: time in ${unit}`:''} · {key}</p>{controls}{children}</div>
 </div>
}
