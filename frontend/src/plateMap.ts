/** Drawing wells: a culture's wells as they lie on the plate, and the lines, gene names and empty rows of a plate map. */
import {parseWell,wellName} from './plateLayout'

/** A block may miss a few wells and still be drawn as a block; larger gaps mean the wells lie apart. */
const MAX_BLOCK_ROWS=4,MAX_BLOCK_COLUMNS=6,MAX_GAPS=2,MAX_ON_ONE_LINE=8
export type DotGrid<T>={columns:number;cells:(T|null)[]}

/** A culture's wells laid out as on the plate, or on one line when they lie apart or under one another. */
export function dotGrid<T extends {well:string}>(wells:T[],line=false):DotGrid<T> {
 const placed=wells.map(well=>({well,at:parseWell(well.well)})).sort((a,b)=>(a.at?.row??99)-(b.at?.row??99)||(a.at?.col??99)-(b.at?.col??99))
 const oneLine={columns:Math.min(wells.length,MAX_ON_ONE_LINE),cells:placed.map(({well})=>well)}
 // A well that occurs twice in the file has two dots, which a drawing of the plate would lay on top of each other.
 const twice=new Set(wells.map(well=>well.well)).size<wells.length
 if(line||!wells.length||twice||placed.some(({at})=>!at))return oneLine
 const rows=placed.map(({at})=>at!.row),columns=placed.map(({at})=>at!.col),top=Math.min(...rows),left=Math.min(...columns)
 const height=Math.max(...rows)-top+1,width=Math.max(...columns)-left+1
 if(width===1||height>MAX_BLOCK_ROWS||width>MAX_BLOCK_COLUMNS||height*width-wells.length>MAX_GAPS)return oneLine
 return {columns:width,cells:Array.from({length:height*width},(_,index)=>
  placed.find(({at})=>at!.row===top+Math.floor(index/width)&&at!.col===left+index%width)?.well??null)}
}

export type MapCell={culture:string;condition:string;assay:string}
export type Edge='condition'|'culture'|'gene'|null
export type Edges={left:Edge;top:Edge}

const edgeBetween=(one:MapCell|undefined,other:MapCell|undefined):Edge=>{
 if(!one||!other)return null
 if(one.condition!==other.condition)return 'condition'
 if(one.culture!==other.culture)return 'culture'
 return one.assay!==other.assay?'gene':null
}

/** The line to draw before a well (left) and above it (top): only between two wells that are both in use. */
export function wellEdges(cells:Map<string,MapCell>):Map<string,Edges> {
 return new Map([...cells].map(([well,cell])=>{
  const at=parseWell(well),beside=(row:number,col:number)=>row<0||col<0?undefined:cells.get(wellName(row,col))
  return [well,at?{left:edgeBetween(beside(at.row,at.col-1),cell),top:edgeBetween(beside(at.row-1,at.col),cell)}:{left:null,top:null}]
 }))
}

export type RowSegment={row:number}|{from:number;to:number}
/** The rows to draw; two or more empty rows in succession become one line. */
export function rowSegments(used:Set<number>,height:number):RowSegment[] {
 const runs=Array.from({length:height},(_,row)=>row).reduce((found,row)=>{
  const last=found[found.length-1]
  return !used.has(row)&&last&&!last.used?[...found.slice(0,-1),{...last,to:row}]:[...found,{used:used.has(row),from:row,to:row}]
 },[] as {used:boolean;from:number;to:number}[])
 return runs.map(run=>run.from===run.to?{row:run.from}:{from:run.from,to:run.to})
}

const GENES_NAMED_PER_ROW=2
export type RowBand={from:number;to:number;label:string}
/** The gene (or control) of each plate row, once per block of rows. Two genes in one row are both named, left to right; with more, none is. */
export function rowBands(rows:WellPlace[]):RowBand[] {
 const byRow=rows.reduce((found,row)=>{const at=parseWell(row.well);return at?found.set(at.row,[...(found.get(at.row)??[]),row]):found},new Map<number,WellPlace[]>())
 const labels=[...byRow].sort(([a],[b])=>a-b).flatMap(([row,wells])=>{
  const ordered=[...wells].sort((a,b)=>parseWell(a.well)!.col-parseWell(b.well)!.col),samples=ordered.filter(well=>well.role!=='control')
  const names=[...new Set(samples.length?samples.map(well=>well.assay):ordered.map(well=>well.sample))]
  return names.length<=GENES_NAMED_PER_ROW?[{from:row,to:row,label:names.join(', ')}]:[]
 })
 return labels.reduce((bands,band)=>{
  const last=bands[bands.length-1]
  return last&&last.label===band.label&&last.to===band.from-1?[...bands.slice(0,-1),{...last,to:band.to}]:[...bands,band]
 },[] as RowBand[])
}
type WellPlace={well:string;assay:string;role:string;sample:string}
