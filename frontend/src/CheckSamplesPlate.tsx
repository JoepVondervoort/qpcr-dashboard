import {useEffect,useState,type CSSProperties} from 'react'
import type {WellRow} from './plateCheck'
import type {Culture} from './checkSamples'
import {dragged,startDrag,type Drag} from './excludedWells'
import {ROW_LETTERS,parseWell,plateDimensions,plateSizeOf,wellName} from './plateLayout'
import {rowBands,rowSegments,wellEdges,type Edges} from './plateMap'
import {sampleKey} from './plotData'
import {rowSignal} from './wellSignal'

/** While wells are picked, a click or drag chooses wells instead of showing their culture. */
export type Picking={picked:string[];pickable:ReadonlySet<string>;onPick:(wells:string[])=>void}
type Props={picking?:Picking;name:string;plateSize:number|null|undefined;rows:WellRow[];cultures:Map<string,Culture>;selected:string|null;gene:string|null;onSelect:(key:string)=>void}
type MapWell={rows:WellRow[];culture:Culture|undefined;edges:Edges|undefined}

/** On a 384-well plate every other column number is left out: all 24 would run together. */
const ALL_COLUMNS_NAMED=12
const measured=(row:WellRow)=>`${row.assay} ${row.ct==null?'no Ct':`Ct ${row.ct.toFixed(2)}`}${row.excluded?', excluded':''}`
function wellTitle(well:string,{rows,culture}:MapWell):string {
 const who=culture?.name??(rows[0].role==='control'?`${rows[0].sample} (control)`:'no sample name')
 return `${well}: ${rows.map(measured).join(', ')} · ${who}`
}

/** The wells in use, each with its culture and the lines around it. */
function mapWells(rows:WellRow[],cultures:Map<string,Culture>):Map<string,MapWell> {
 const byWell=rows.reduce((found,row)=>found.set(row.well,[...(found.get(row.well)??[]),row]),new Map<string,WellRow[]>())
 const cultureOf=(row:WellRow)=>row.role==='sample'?cultures.get(sampleKey(row.run,row.sample)):undefined
 const edges=wellEdges(new Map([...byWell].map(([well,here])=>{
  const culture=cultureOf(here[0])
  return [well,{culture:culture?.key??`${here[0].role}:${here[0].sample}`,condition:culture?.condition??here[0].role,assay:here.map(row=>row.assay).join('+')}]
 })))
 return new Map([...byWell].map(([well,here])=>[well,{rows:here,culture:cultureOf(here[0]),edges:edges.get(well)}]))
}

/** `inert`: shown, but not to be clicked while other wells are being picked. */
function Well({well,entry,selected,gene,onSelect,inert}:{well:string;entry:MapWell;inert:boolean}&Pick<Props,'selected'|'gene'|'onSelect'>) {
 const {rows,culture}=entry,shown=rows.filter(row=>!gene||row.assay===gene),signals=(shown.length?shown:rows).map(rowSignal)
 const state={'data-signal':signals.includes('signal')?'signal':signals.includes('none')?'none':'excluded','data-role':rows[0].role,'data-dim':Boolean(gene&&!shown.length)||undefined}
 const title=wellTitle(well,entry)
 return culture&&!inert?<button type="button" tabIndex={-1} aria-label={title} title={title} aria-pressed={culture.key===selected} {...state} style={{'--fill':culture.fill} as CSSProperties} onClick={()=>onSelect(culture.key)}/>
  :<i role="img" aria-label={title} title={title} {...state} style={culture&&{'--fill':culture.fill} as CSSProperties}/>
}

/** One well that can be picked: with the mouse, by dragging, or with the keyboard. */
function PickWell({well,entry,picking,drag,onDrag}:{well:string;entry:MapWell;picking:Picking;drag:Drag|null;onDrag:(drag:Drag)=>void}) {
 const title=wellTitle(well,entry),signals=entry.rows.map(rowSignal),{picked,pickable,onPick}=picking
 const start=()=>{const next=startDrag(picked,well);onPick(dragged(next,well,pickable));return next}
 return <button type="button" aria-label={title} title={title} aria-pressed={picked.includes(well)} data-pick="true" data-role={entry.rows[0].role} data-signal={signals.includes('signal')?'signal':signals.includes('none')?'none':'excluded'} style={{'--fill':entry.culture?.fill} as CSSProperties}
  onPointerDown={event=>{event.preventDefault();event.currentTarget.releasePointerCapture?.(event.pointerId);onDrag(start())}} onPointerEnter={()=>{if(drag)onPick(dragged(drag,well,pickable))}} onClick={event=>{if(event.detail===0)start()}}/>
}

/** The qPCR plate beside the table: lines between cultures, genes named beside their rows, empty rows left out. */
export function CheckSamplesPlate({picking,name,plateSize,rows,cultures,selected,gene,onSelect}:Props) {
 const [drag,setDrag]=useState<Drag|null>(null)
 useEffect(()=>{const stop=()=>setDrag(null);window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',stop);return()=>{window.removeEventListener('pointerup',stop);window.removeEventListener('pointercancel',stop)}},[])
 const wells=mapWells(rows,cultures)
 const {rows:height,cols:width}=plateDimensions(plateSizeOf(plateSize,wells.keys()))
 const segments=rowSegments(new Set([...wells.keys()].flatMap(well=>{const at=parseWell(well);return at?[at.row]:[]})),height)
 const lineOf=(row:number)=>2+segments.findIndex(segment=>'row' in segment&&segment.row===row)
 const bands=rowBands(rows)
 return <div className="map-scroll"><div className="culture-map" data-picking={picking?true:undefined} role="group" aria-label={`qPCR plate ${name}`} style={{gridTemplateColumns:`${bands.length?'fit-content(84px)':'0'} max-content repeat(${width},minmax(12px,1fr))`}}>
  {Array.from({length:width},(_,col)=><span key={col} className="map-axis" style={{gridRow:1,gridColumn:col+3}}>{width<=ALL_COLUMNS_NAMED||col%2===0?col+1:''}</span>)}
  {bands.map(band=><span key={band.from} className="map-band" style={{gridRow:`${lineOf(band.from)} / span ${band.to-band.from+1}`,gridColumn:1}}>{band.label}</span>)}
  {segments.map((segment,index)=>'from' in segment?<span key={segment.from} className="map-empty" style={{gridRow:index+2,gridColumn:'3 / -1'}}>Rows {ROW_LETTERS[segment.from]}–{ROW_LETTERS[segment.to]} are empty</span>
   :[<span key={segment.row} className="map-axis" style={{gridRow:index+2,gridColumn:2}}>{ROW_LETTERS[segment.row]}</span>,
    ...Array.from({length:width},(_,col)=>{const well=wellName(segment.row,col),entry=wells.get(well)
     return entry&&<span key={well} className="map-well" data-left={entry.edges?.left??undefined} data-top={entry.edges?.top??undefined} style={{gridRow:index+2,gridColumn:col+3}}>{picking?.pickable.has(well)?<PickWell well={well} entry={entry} picking={picking} drag={drag} onDrag={setDrag}/>:<Well inert={Boolean(picking)} well={well} entry={entry} selected={selected} gene={gene} onSelect={onSelect}/>}</span>})])}
 </div></div>
}
