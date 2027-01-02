import type {CSSProperties} from 'react'
import type {SampleGene,SampleWell} from './plateCheck'
import {dotGrid} from './plateMap'
import {signalOf} from './wellSignal'
import './wellDots.css'

const dotText=(well:SampleWell)=>{
 const ct=well.ct==null?'no Ct':`Ct ${well.ct.toFixed(2)}`
 return `${well.well}: ${ct}${well.excluded?', excluded':''}`
}

/** The qPCR wells of one gene in one culture: filled = gave a Ct, open = no Ct, crossed out = excluded. */
export function WellDots({gene,fill,line=false}:{gene:SampleGene;fill:string|undefined;line?:boolean}) {
 const grid=dotGrid(gene.wells,line),used=gene.wells.filter(well=>well.used).length,excluded=gene.wells.filter(well=>well.excluded).length
 const text=`${gene.assay}: ${used} of ${gene.wells.length} wells ${excluded?`used, ${excluded} excluded`:'gave a Ct'}`
 return <span className="well-dots" role="img" aria-label={text} style={{gridTemplateColumns:`repeat(${grid.columns},auto)`,'--fill':fill} as CSSProperties}>
  {grid.cells.map((well,index)=><i key={index} data-signal={well?signalOf(well):undefined} title={well?dotText(well):undefined}/>)}
 </span>
}

/** The mean Ct, or that there is none. */
export function MeanCt({gene}:{gene:SampleGene}) {
 if(gene.mean!=null)return <strong title={`Mean Ct ${gene.mean.toFixed(2)}`}>{gene.mean.toFixed(1)}</strong>
 return <strong className="no-ct">{gene.wells.every(well=>well.excluded)?'excluded':'no Ct'}</strong>
}

/** "2 of 4": how many of the wells the mean rests on. */
export function WellCount({gene}:{gene:SampleGene}) {
 const used=gene.wells.filter(well=>well.used).length,excluded=gene.wells.filter(well=>well.excluded).length
 return <small className={used<gene.wells.length?'no-ct':undefined}>{used} of {gene.wells.length}{excluded>0&&excluded<gene.wells.length?`, ${excluded} excluded`:''}</small>
}

/** `selected`: what an outlined well means here. */
export function DotLegend({selected,controls=false}:{selected?:string;controls?:boolean}) {
 return <p className="dot-legend"><span><i data-signal="signal"/>gave a Ct</span><span><i data-signal="none"/>no Ct</span><span><i data-signal="excluded"/>excluded</span>
  {controls&&<span><i data-signal="signal" data-control="true"/>control well, such as water</span>}{selected&&<span><i data-signal="signal" data-selected="true"/>{selected}</span>}</p>
}
