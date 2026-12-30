import type {FigureTheme} from './figureTheme'
import type {Bracket} from './conditionAxis'

export type AxisTick={position:number;key?:string;/** Name, one entry per line. */lines:string[];/** Number of cultures (or wells) here. */count:string;/** What the condition is, or is compared with. */notes:string[]}
export type AxisRows={/** Top of each row, in SVG units. */count:number|null;label:number;note:number;bracket:number|null}
const LINE=15

/** Under the x axis: n of every condition, its name, and brackets around what is compared. */
export function AxisLabels({ticks,rows,brackets,turned,bottom,left,showN,theme}:{ticks:AxisTick[];rows:AxisRows;brackets:Bracket[];turned:boolean;bottom:number;left:number;/** The numbers are cultures, so the row is called n. */showN:boolean;theme:FigureTheme}) {
 const size=theme.text.tick,at=(key:string)=>ticks.find(tick=>tick.key===key)?.position
 const half=ticks.length>1?Math.min(...ticks.slice(1).map((tick,i)=>tick.position-ticks[i].position))*.4:20
 return <g>
  {rows.count!=null&&showN&&<text x={left-9} y={rows.count} textAnchor="end" fontSize={size} fontStyle="italic" fill={theme.muted}>n</text>}
  {ticks.map((tick,i)=><g data-axis-tick="x" key={i}>
   <line x1={tick.position} x2={tick.position} y1={bottom} y2={bottom+4} stroke={theme.axis} strokeWidth={theme.axisWidth}/>
   {rows.count!=null&&<text data-condition-n="true" x={tick.position} y={rows.count} textAnchor="middle" fontSize={size} fill={theme.muted}>{tick.count}</text>}
   {tick.lines.length>0&&(turned
    ?<text transform={`translate(${tick.position+4} ${rows.label-3}) rotate(-40)`} textAnchor="end" fontSize={size} fill={theme.ink}>{tick.lines.map((line,j)=><tspan key={j} x="0" dy={j?LINE-2:0}>{line}</tspan>)}</text>
    :<text x={tick.position} y={rows.label} textAnchor="middle" fontSize={size} fill={theme.ink}>{tick.lines.map((line,j)=><tspan key={j} x={tick.position} dy={j?LINE:0}>{line}</tspan>)}</text>)}
   {tick.notes.length>0&&<text data-condition-note="true" x={tick.position} y={rows.note} textAnchor="middle" fontSize={size} fill={theme.muted}>{tick.notes.map((line,j)=><tspan key={j} x={tick.position} dy={j?LINE:0}>{line}</tspan>)}</text>}
  </g>)}
  {rows.bracket!=null&&brackets.map(bracket=>{
   const places=bracket.keys.flatMap(key=>at(key)??[])
   if(!places.length)return null
   const from=Math.min(...places)-half,to=Math.max(...places)+half
   return <g data-bracket={bracket.label} key={bracket.keys.join()}><line x1={from} x2={to} y1={rows.bracket!} y2={rows.bracket!} stroke={theme.muted} strokeWidth={theme.axisWidth}/>
    <text x={(from+to)/2} y={rows.bracket!+LINE+2} textAnchor="middle" fontSize={size} fill={theme.ink}>{bracket.label}</text></g>
  })}
 </g>
}
