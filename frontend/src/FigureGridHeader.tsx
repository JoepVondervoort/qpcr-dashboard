import type {ReactNode} from 'react'
import type {YScale} from './logScale'

type Props={series:string[];colorOf:(series:string)=>string|null;labelFor:(label:string)=>string;kind:'ct'|'expression';scale:YScale;bars:boolean;significance?:boolean;control:string;
 /** The wells have no sample names yet: no cultures, means or n to explain. */
 unnamed?:boolean;
 /** Which condition is compared with which control, when the axis can only say "own control". */
 pairs?:string[];
 /** Figures with time points have a line per series; without them the conditions stand on the axis. */
 timed:boolean;/** What every condition has in common, said here once. */shared?:string;/** Fewest cultures for which an SD is drawn. */spreadFrom?:number;timeUnit?:'day'|'hour';children?:ReactNode}

/** One legend and one key for a grid of figure panels, so each panel can show data only. */
export function FigureGridHeader({series,colorOf,labelFor,kind,scale,bars,significance=false,control,unnamed=false,pairs=[],timed,shared='',spreadFrom,timeUnit,children}:Props) {
 const log=kind==='expression'&&scale==='log2',unit=timeUnit==='hour'?'hours':'days'
 const axis=kind==='ct'?'Y: Ct (cycles)':`Y: fold change vs ${control}${log?' (log₂ scale)':''}`
 const key=unnamed?'small dot: one qPCR well; no mean or n, because the wells have no sample name yet':[`dot: one culture${kind==='ct'?', with its qPCR wells as small dots':''}`,`${bars?'bar from 1×':'line'}: ${log?'geometric mean, whiskers ×/÷ SD':'mean, whiskers ± SD'}${spreadFrom?` (from ${spreadFrom} cultures)`:''}`,
  kind==='expression'?`dashed line: 1×, the control`:'',significance?'*: Holm-adjusted difference from the control (p in the notes of each panel)':''].filter(Boolean).join(' · ')
 const controls=kind==='expression'&&pairs.length>0&&<p className="grid-key">Controls: {pairs.join(' · ')}</p>
 return <div className="figure-grid-header">
  {(timed||series.length>1)&&<ul className="grid-legend" aria-label="Series in these figures">{series.map(label=>{const color=colorOf(label);return <li key={label}>{color&&<i style={{background:color}} aria-hidden="true"/>}{labelFor(label)}</li>})}</ul>}
  {shared&&<p className="grid-shared">All conditions: <strong>{shared}</strong></p>}
  <details className="grid-reading-guide"><summary>{axis}{timeUnit?` · time in ${unit}`:''} · Reading guide</summary><p className="grid-key">{key} · export a panel for its full legend</p>{controls}{children}</details>
  <div className="print-only grid-print-key"><p className="grid-key">{axis}{timeUnit?` · X: time in ${unit}`:''} · {key}</p>{controls}{children}</div>
 </div>
}
