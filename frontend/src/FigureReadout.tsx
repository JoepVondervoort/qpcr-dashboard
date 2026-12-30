import type {ReactNode} from 'react'
import type {Observation} from './plotData'
import type {YScale} from './logScale'
import {readoutRows,type ReadoutRow} from './figureReadout'
import {SPREAD_NAME,type Spread} from './errorBars'
import {figureCategories} from './figureConditions'
import {conditionAxis} from './conditionAxis'

export type ReadoutFact={label:string;value:ReactNode}
const fold=(value:number)=>`${Number(value.toPrecision(3))}×`

/** The numbers behind the inspected figure, next to it: per series and time point, plus provenance. */
export function FigureReadout({observations,kind,scale,spreadKind,colorOf,labelFor,facts}:{observations:Observation[];kind:'ct'|'expression';scale:YScale;spreadKind:Spread;colorOf:(series:string)=>string;labelFor:(label:string)=>string;facts:ReadoutFact[]}) {
 const rows=readoutRows(observations,kind,scale,spreadKind),spreadName=SPREAD_NAME[spreadKind]
 const series=[...new Map(rows.map(row=>[row.series,row.seriesLabel])).entries()]
 const timed=observations.some(point=>point.time!=null)
 // The same short names and groups as under the axis of the figure.
 const naming=conditionAxis(timed?[]:figureCategories(observations))
 const line=(row:ReadoutRow)=><tr key={row.category}><th scope="row" title={row.categoryLabel}>{labelFor(naming.short[row.category]??row.categoryLabel)}{row.isControl&&<small>control</small>}</th><td className="readout-value">{value(row)}</td><td className="readout-spread">{spread(row)}</td><td className="readout-n">n = {row.n}</td></tr>
 const log=kind==='expression'&&scale==='log2'
 const value=(row:ReadoutRow)=>kind==='ct'?row.center.toFixed(2):fold(row.center)
 const spread=(row:ReadoutRow)=>row.spread==null?'':kind==='ct'?`± ${row.spread.toFixed(2)}`:log?`×/÷ ${row.spread.toFixed(2)}`:`± ${Number(row.spread.toPrecision(2))}`
 return <aside className="figure-readout" aria-label="Values in this figure">
  <header><h5>{kind==='ct'?'Mean Ct':'Fold change'}</h5><small>{kind==='ct'?`mean ± ${spreadName} of the cultures`:log?`geometric mean ×/÷ ${spreadName}`:`mean ± ${spreadName}`}</small></header>
  {naming.shared&&<p className="readout-shared">{labelFor(naming.shared)}</p>}
  {!rows.length&&<p className="muted-text">No values in this selection.</p>}
  {series.map(([key,label])=><section key={key}>{(series.length>1||timed)&&<h6><i style={{background:colorOf(label)}} aria-hidden="true"/>{labelFor(label)}</h6>}
   <table>{naming.brackets.length?naming.brackets.map(group=>{const own=rows.filter(row=>row.series===key&&group.keys.includes(row.category));return own.length>0&&<tbody key={group.label}><tr><th scope="rowgroup" colSpan={4} className="readout-group">{labelFor(group.label)}</th></tr>{own.map(line)}</tbody>}):<tbody>{rows.filter(row=>row.series===key).map(line)}</tbody>}</table>
  </section>)}
  <dl>{facts.map(fact=><div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>
 </aside>
}
