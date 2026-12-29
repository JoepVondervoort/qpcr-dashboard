import type {ReactNode} from 'react'
import type {YScale} from './logScale'

type Props={series:string[];colorOf:(series:string)=>string|null;labelFor:(label:string)=>string;kind:'ct'|'expression';scale:YScale;bars:boolean;significance?:boolean;control:string;
 /** Which condition is compared with which control, when the axis can only say "own control". */
 pairs?:string[];
 /** Figures with time points have a line per series; without them the conditions stand on the axis. */
 timed:boolean;timeUnit?:'day'|'hour';children?:ReactNode}

/** One legend and one key for a grid of figure panels, so each panel can show data only. */
export function FigureGridHeader({series,colorOf,labelFor,kind,scale,bars,significance=false,control,pairs=[],timed,timeUnit,children}:Props) {
 const log=kind==='expression'&&scale==='log2',unit=timeUnit==='hour'?'hours':'days'
 const axis=kind==='ct'?'Y: Ct (cycles)':`Y: fold change vs ${control}${log?' (log₂ scale)':''}`
 const key=[`circle: one culture${kind==='ct'?', with its qPCR wells as small dots':''}`,`${bars?'bar from 1×':'line'}: ${log?'geometric mean, whiskers ×/÷ SD':'mean ± SD'}`,
  kind==='expression'?`dashed line: 1×, the control`:'',significance?'*: Holm-adjusted difference from the control (p in the notes of each panel)':''].filter(Boolean).join(' · ')
 const controls=kind==='expression'&&pairs.length>0&&<p className="grid-key">Controls: {pairs.join(' · ')}</p>
 return <div className="figure-grid-header">
  {(timed||series.length>1)&&<ul className="grid-legend" aria-label="Series in these figures">{series.map(label=>{const color=colorOf(label);return <li key={label}>{color&&<i style={{background:color}} aria-hidden="true"/>}{labelFor(label)}</li>})}</ul>}
  <details className="grid-reading-guide"><summary>{axis}{timeUnit?` · time in ${unit}`:''} · Reading guide</summary><p className="grid-key">{key} · export a panel for its full legend and notes</p>{controls}{children}</details>
  <div className="print-only grid-print-key"><p className="grid-key">{axis}{timeUnit?` · X: time in ${unit}`:''} · {key}</p>{controls}{children}</div>
 </div>
}
