import type {Ref} from 'react'
import type {FigureTheme} from './figureTheme'
import {clip,textWidth,ticks} from './axisTicks'

const MAX_WIDTH=560

type Bar={label:string;value:number;note?:string}
type Guide={value:number;label:string}

/** Horizontal bars on one zero-based axis, with dashed guide lines at the published cut-offs. */
export function BarFigure({rows,guides,title,axisTitle,color,theme,width,svgRef,digits=2,italic=false}:{rows:Bar[];guides:Guide[];title:string;axisTitle:string;color:string;theme:FigureTheme;width:number;svgRef?:Ref<SVGSVGElement>;digits?:number;/** The labels are gene names. */italic?:boolean}) {
 // Drawn at the card's own width (text stays at its set size), but never wider than a readable bar chart.
 const T=theme.text,W=Math.max(260,Math.min(MAX_WIDTH,width)),rowHeight=26,barHeight=14
 const left=Math.min(170,24+Math.max(40,...rows.map(row=>textWidth(row.label,T.tick)*1.1))),right=52,top=24
 const height=top+rows.length*rowHeight+42
 const max=Math.max(...rows.map(row=>row.value),...guides.map(guide=>guide.value),1e-9)*1.08
 const x=(value:number)=>left+value/max*(W-left-right)
 const axisY=top+rows.length*rowHeight+4,axisTicks=ticks(0,max,4)
 const bar=(value:number,yTop:number)=>{const x0=x(0),x1=Math.max(x(value),x0+1),r=Math.min(4,(x1-x0)/2)
  return `M${x0},${yTop}H${x1-r}Q${x1},${yTop} ${x1},${yTop+r}V${yTop+barHeight-r}Q${x1},${yTop+barHeight} ${x1-r},${yTop+barHeight}H${x0}Z`}
 return <svg ref={svgRef} viewBox={`0 0 ${W} ${height}`} width={W} height={height} style={{maxWidth:'100%',height:'auto',fontFamily:theme.font}} role="img"
  aria-label={`${title}: ${rows.map(row=>`${row.label} ${row.value.toFixed(digits)}`).join(', ')}`}>
  <rect width={W} height={height} fill="#fff"/>
  {axisTicks.map(tick=><g key={tick}>
   {theme.grid&&<line x1={x(tick)} x2={x(tick)} y1={top-4} y2={axisY} stroke={theme.gridColor}/>}
   <text x={x(tick)} y={axisY+16} textAnchor="middle" fontSize={T.tick} fill={theme.muted}>{tick}</text>
  </g>)}
  {guides.map(guide=><g key={guide.label}>
   <line x1={x(guide.value)} x2={x(guide.value)} y1={top-6} y2={axisY} stroke={theme.baseline.color} strokeWidth={theme.baseline.width} strokeDasharray={theme.baseline.dash}/>
   {!axisTicks.some(tick=>Math.abs(tick-guide.value)<1e-9)&&<text x={x(guide.value)} y={top-10} textAnchor="middle" fontSize={T.tick} fill={theme.muted}>{guide.label}</text>}
  </g>)}
  {rows.map((row,index)=>{const yTop=top+index*rowHeight+(rowHeight-barHeight)/2
   return <g key={row.label}>
    <text x={left-8} y={yTop+barHeight-3} textAnchor="end" fontSize={T.tick} fontStyle={italic?'italic':undefined} fill={theme.ink}>{clip(row.label,left-12,T.tick*1.1)}<title>{row.label}</title></text>
    <path d={bar(row.value,yTop)} fill={color}><title>{`${row.label}: ${row.value.toFixed(digits)}${row.note?` · ${row.note}`:''}`}</title></path>
    <text x={Math.max(x(row.value),x(0)+1)+5} y={yTop+barHeight-3} fontSize={T.tick} fill={theme.muted}>{row.value.toFixed(digits)}</text>
   </g>})}
  <line x1={x(0)} x2={x(0)} y1={top-4} y2={axisY} stroke={theme.axis} strokeWidth={theme.axisWidth}/>
  <text x={(left+W-right)/2} y={axisY+34} textAnchor="middle" fontSize={T.axisTitle} fill={theme.ink}>{axisTitle}</text>
 </svg>
}
