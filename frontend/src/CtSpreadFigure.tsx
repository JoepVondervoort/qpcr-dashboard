import {useMemo,useState,type Ref} from 'react'
import type {FigureTheme} from './figureTheme'
import {flowLegend} from './figureLayout'
import {beeswarm} from './beeswarm'
import {sampleSD} from './plotData'
import {clip,textWidth,ticks} from './axisTicks'
import type {StabilitySample} from './stability'

const MARGIN={left:58,right:12},PLOT_HEIGHT=270,LABEL_HEIGHT=52,MAX_DOT=4,MIN_DOT=2.2,MAX_BAND=170
const BAND_FILL='#e3ecec'

function quantile(sorted:number[],q:number):number {
 const position=(sorted.length-1)*q,low=Math.floor(position),high=Math.ceil(position)
 return sorted[low]+(sorted[high]-sorted[low])*(position-low)
}

type Props={samples:StabilitySample[];genes:string[];groups:string[];colorOf:(group:string)=>string|null;/** Color of the dots when conditions have none of their own. */color:string;theme:FigureTheme;width:number;
 /** Each dot is a well, because the samples have no names. */wells?:boolean;svgRef?:Ref<SVGSVGElement>}
type Hover={key:string;gene:string;x:number;y:number}

/** Every sample's Ct for each compared gene, around the median and over the middle half; its SD stands under the gene. */
export function CtSpreadFigure({samples,genes,groups,colorOf,color,theme,width,wells=false,svgRef}:Props) {
 const [hover,setHover]=useState<Hover|null>(null)
 const T=theme.text,W=Math.max(260,Math.round(width)),plotWidth=W-MARGIN.left-MARGIN.right,band=plotWidth/Math.max(1,genes.length)
 const legendItems=groups.length>1?groups.filter(group=>colorOf(group)!=null):[]
 const legend=flowLegend(legendItems.map(group=>18+textWidth(group,T.legend)),plotWidth,16)
 const top=14+(legend.rows?legend.rows*18+8:0),bottom=top+PLOT_HEIGHT,height=bottom+LABEL_HEIGHT
 const values=samples.flatMap(sample=>genes.flatMap(gene=>sample.ct[gene]??[]))
 const low=Math.floor(Math.min(...values,40)-.5),high=Math.ceil(Math.max(...values,0)+.5)
 // Higher Ct up, as in the per-gene Ct figures.
 const y=(ct:number)=>top+(high-ct)/(high-low||1)*PLOT_HEIGHT
 const center=(index:number)=>MARGIN.left+band*(index+.5)
 const room=Math.min(band*.86,MAX_BAND),most=Math.max(1,...genes.map(gene=>samples.filter(sample=>sample.ct[gene]!=null).length))
 const radius=Math.max(MIN_DOT,Math.min(MAX_DOT,MAX_DOT*Math.sqrt(60/most)))
 // Hovering redraws the figure; the places of the dots only change with the data and the size.
 const placed=useMemo(()=>genes.map(gene=>{
  const own=samples.filter(sample=>sample.ct[gene]!=null),scale=PLOT_HEIGHT/(high-low||1)
  const offsets=beeswarm(own.map(sample=>(high-sample.ct[gene])*scale),radius,room)
  return new Map(own.map((sample,index)=>[sample.key,offsets[index]]))
 }),[samples,genes,high,low,radius,room])
 const pointX=(index:number,key:string)=>center(index)+(placed[index].get(key)??0)
 const hovered=hover?samples.find(sample=>sample.key===hover.key):null
 return <div className="stability-figure-frame" onMouseLeave={()=>setHover(null)}>
  <svg ref={svgRef} viewBox={`0 0 ${W} ${height}`} width={W} height={height} style={{maxWidth:'100%',height:'auto',fontFamily:theme.font}} role="img"
   aria-label={`Ct of ${genes.length} genes in ${samples.length} ${wells?'wells':'samples'}. Each dot is one ${wells?'well':'sample'}; the line is the median and the band the middle half.`}>
   <rect width={W} height={height} fill="#fff"/>
   {legendItems.map((group,index)=>{const item=legend.items[index],x=MARGIN.left+item.x,ly=12+item.row*18
    return <g key={group}><circle cx={x+5} cy={ly+6} r={MAX_DOT} fill={colorOf(group)!}/><text x={x+14} y={ly+10} fontSize={T.legend} fill={theme.ink}>{group}</text></g>})}
   {ticks(low,high).map(tick=><g key={tick}>
    {theme.grid&&<line x1={MARGIN.left} x2={W-MARGIN.right} y1={y(tick)} y2={y(tick)} stroke={theme.gridColor}/>}
    <line x1={MARGIN.left-4} x2={MARGIN.left} y1={y(tick)} y2={y(tick)} stroke={theme.axis} strokeWidth={theme.axisWidth}/>
    <text x={MARGIN.left-8} y={y(tick)+T.tick*.35} textAnchor="end" fontSize={T.tick} fill={theme.muted}>{tick}</text>
   </g>)}
   <line x1={MARGIN.left} x2={MARGIN.left} y1={top} y2={bottom} stroke={theme.axis} strokeWidth={theme.axisWidth}/>
   <line x1={MARGIN.left} x2={W-MARGIN.right} y1={bottom} y2={bottom} stroke={theme.axis} strokeWidth={theme.axisWidth}/>
   <text transform={`translate(${6+T.axisTitle} ${top+PLOT_HEIGHT/2}) rotate(-90)`} textAnchor="middle" fontSize={T.axisTitle} fill={theme.ink}>{wells?'Ct per qPCR well':'Mean Ct per sample'} (cycles)</text>
   {genes.map((gene,index)=>{
    const own=samples.flatMap(sample=>sample.ct[gene]??[]).sort((a,b)=>a-b),sd=sampleSD(own),x=center(index),half=room/2
    return <g key={gene} data-gene={gene} aria-hidden="true">
     {own.length>0&&<rect x={x-half} width={half*2} y={y(quantile(own,.75))} height={Math.max(1,y(quantile(own,.25))-y(quantile(own,.75)))} fill={BAND_FILL}/>}
     <text x={x} y={bottom+20} textAnchor="middle" fontSize={T.axisTitle} fontStyle="italic" fill={theme.ink}>{clip(gene,band-6,T.axisTitle)}<title>{gene}</title></text>
     <text data-spread="true" x={x} y={bottom+38} textAnchor="middle" fontSize={T.tick} fill={theme.muted}>{sd==null?'':`SD ${sd.toFixed(2)}`}</text>
    </g>})}
   {hovered&&!wells&&<polyline aria-hidden="true" fill="none" stroke={theme.ink} strokeWidth={1.25} strokeDasharray="3 3"
    points={genes.flatMap((gene,index)=>hovered.ct[gene]==null?[]:[`${pointX(index,hovered.key)},${y(hovered.ct[gene])}`]).join(' ')}/>}
   {genes.map((gene,index)=>samples.map(sample=>{
    const ct=sample.ct[gene]
    if(ct==null)return null
    const active=hover?.key===sample.key,x=pointX(index,sample.key),py=y(ct)
    return <circle key={`${gene}:${sample.key}`} data-sample={sample.sample} cx={x} cy={py} r={active?radius+1.5:radius} fill={colorOf(sample.group)??color}
     stroke={active?theme.ink:'none'} strokeWidth={1.5} opacity={hover&&!active?.28:.88} onMouseEnter={()=>setHover({key:sample.key,gene,x,y:py})}/>
   }))}
   {genes.map((gene,index)=>{
    const own=samples.flatMap(sample=>sample.ct[gene]??[]).sort((a,b)=>a-b),x=center(index),half=room/2
    return own.length>0&&<line key={gene} aria-hidden="true" pointerEvents="none" x1={x-half} x2={x+half} y1={y(quantile(own,.5))} y2={y(quantile(own,.5))} stroke={theme.ink} strokeWidth={1.8}/>
   })}
  </svg>
  {hover&&hovered&&<div className="stability-tooltip" aria-hidden="true" style={{left:`${hover.x/W*100}%`,top:`${hover.y/height*100}%`}}>
   <strong>{wells?`Well ${hovered.sample}`:hovered.sample}</strong>{hovered.group&&<span>{hovered.group}</span>}
   {genes.filter(gene=>!wells||hovered.ct[gene]!=null).map(gene=><span key={gene} data-active={gene===hover.gene}>{gene}: {hovered.ct[gene]==null?'not measured':`Ct ${hovered.ct[gene].toFixed(2)}`}{hovered.wells[gene]&&hovered.wells[gene].used!==hovered.wells[gene].total?` (${hovered.wells[gene].used}/${hovered.wells[gene].total} wells)`:''}</span>)}
  </div>}
 </div>
}
