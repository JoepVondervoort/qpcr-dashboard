import {mean,type Observation} from './plotData'
import {pointOffsets} from './figureLayout'
import {beeswarm} from './beeswarm'
import {showsSpread} from './errorBars'
import type {StyleOptions} from './plotOptions'

export type SampleRef={run:string;sample:string}
export type MarkSummary={members:Observation[];mean:number|null;spread:number|null;upper:number|null;lower:number|null;n:number}
/** bar and outline follow the series; line is the mean and its whiskers. */
export type MarkPaint={bar:string;outline:string;line:string}
type Props={summary:MarkSummary;kind:'ct'|'expression';bars:boolean;/** Where bars start: 1× on a log axis, 0 on a linear one. */barStart:number;technical:boolean;x:number;y:(value:number)=>number;barWidth:number;
 /** Horizontal room for the cultures of this condition. */
 slot:number
 /** Room for a swarm when there are too many cultures to stand in a row; null on a time axis. */
 swarmRoom:number|null
 paint:MarkPaint;pointPaint:(point:Observation)=>string;style:StyleOptions;barKey:string;meanTitle:string;ink:string;selected?:SampleRef|null;onSelect?:(run:string,sample:string)=>void}

/** Size of a culture's dot, as a share of the point size in the settings. */
const CULTURE_RADIUS=.95
/** More cultures than this in one condition form a swarm, instead of a row that would overlap. */
const MAX_IN_ROW=8
const byName=(a:Observation,b:Observation)=>a.sample.localeCompare(b.sample,undefined,{numeric:true})
const isSelected=(selected:SampleRef|null|undefined,member:Observation)=>selected?.run===member.run&&selected.sample===member.sample

/** Wider than a dot, so the ends of an error bar stay visible when a culture lies on them. */
const CAP=8

function MeanAndSpread({summary:{mean:center,spread,upper,lower,n},bars,x,y,slot,barWidth,paint,style,meanTitle}:Props) {
 if(center==null)return null
 const width=Math.max(1,style.outlineWidth),half=Math.max(8,slot/2+5),cap=Math.min(CAP,Math.max(4,barWidth/2-2))
 return <>
  {showsSpread(n,style.errorBars)&&spread!=null&&upper!=null&&lower!=null&&<g data-whisker="true" stroke={paint.line} strokeWidth={width} strokeLinecap="round"><line x1={x} x2={x} y1={y(upper)} y2={y(lower)}/><line x1={x-cap} x2={x+cap} y1={y(upper)} y2={y(upper)}/><line x1={x-cap} x2={x+cap} y1={y(lower)} y2={y(lower)}/></g>}
  {!bars&&<line data-mean-line="true" x1={x-half} x2={x+half} y1={y(center)} y2={y(center)} stroke={paint.line} strokeWidth={width+.8} strokeLinecap="round"><title>{meanTitle}</title></line>}
 </>
}

function Wells({member,x,y,room,style,color}:{member:Observation;x:number;y:(value:number)=>number;room:number;style:StyleOptions;color:string}) {
 const radius=Math.max(1.6,style.pointSize*.45),offsets=pointOffsets(member.values.length,room,radius)
 return <>{member.values.map((value,i)=><circle key={i} cx={x+offsets[i]} cy={y(value)} data-sample={member.sample} r={radius} fill={color} fillOpacity=".35"><title>{member.sample} · {member.categoryLabel} · Ct {value.toFixed(3)} · {member.source} · qPCR well {i+1}</title></circle>)}</>
}

function LeftOutWells({member,x,y,room}:{member:Observation;x:number;y:(value:number)=>number;room:number}) {
 const values=member.omitted??[],offsets=pointOffsets(values.length,room,3)
 return <>{values.map((value,i)=>{const px=x+offsets[i],detail=member.omittedDetails?.[i];return <path key={i} d={`M${px-3},${y(value)-3}l6,6m0,-6l-6,6`} stroke="#a8433f" strokeWidth="1.3"><title>{member.sample} · {member.categoryLabel} · {detail?.well??''} · Ct {value} · {detail?.reason??'Left out'} (not used in the mean)</title></path>})}</>
}

/** One dot per culture. The dot answers "which sample is this?" and opens its calculation. */
function Culture({member,x,y,style,color,kind,ink,selected,onSelect}:Pick<Props,'y'|'style'|'kind'|'ink'|'selected'|'onSelect'>&{member:Observation;x:number;color:string}) {
 const value=mean(member.values)
 if(value==null)return null
 const radius=style.pointSize*CULTURE_RADIUS,cy=y(value)
 return <g data-culture={member.sample} style={onSelect?{cursor:'pointer'}:undefined} onClick={onSelect&&(()=>onSelect(member.run,member.sample))}>
  {onSelect&&<circle cx={x} cy={cy} r={radius+5} fill="transparent" stroke="none"/>}
  {isSelected(selected,member)&&<circle data-selected="true" cx={x} cy={cy} r={radius+3.5} fill="none" stroke={ink} strokeWidth="1.4"/>}
  {/* An opaque base, so whiskers and lines never show through a dot. */}
  <circle cx={x} cy={cy} r={radius} fill="#fff"/>
  <circle cx={x} cy={cy} data-sample={member.sample} r={radius} fill={style.pointFilled?color:'#fff'} stroke={style.pointFilled?'#fff':color} strokeWidth={style.pointFilled?1:1.6}><title>{member.sample} · {member.categoryLabel} · {kind==='ct'?'mean Ct of this culture':'fold change'} {value.toFixed(3)} · {member.source}{onSelect?'\nClick to see how this was calculated.':''}</title></circle>
 </g>
}

/** Bar, whiskers and mean first; the cultures are drawn last, so nothing ever covers a measurement. */
export function ConditionMarks(props:Props) {
 const {summary,kind,bars,barStart,technical,x,y,barWidth,slot,paint,pointPaint,style,onSelect}=props
 const members=[...summary.members].sort(byName),radius=style.pointSize*CULTURE_RADIUS
 const swarm=!technical&&props.swarmRoom!=null&&members.length>MAX_IN_ROW
 const offsets=swarm?beeswarm(members.map(member=>y(mean(member.values)??0)),radius,props.swarmRoom!):pointOffsets(members.length,slot,kind==='ct'?radius+3:radius)
 const spread=!technical&&<MeanAndSpread {...props} slot={swarm?Math.min(props.swarmRoom!,72):slot}/>
 const room=swarm?radius*2:members.length>1?(offsets[1]-offsets[0])*.75:technical?slot:Math.min(slot,18)
 const first=members[0]
 return <g>
  {kind==='expression'&&bars&&summary.mean!=null&&<rect data-mean={summary.mean} data-baseline-y={y(barStart)} x={x-barWidth/2} y={Math.min(y(barStart),y(summary.mean))} width={barWidth} height={Math.abs(y(barStart)-y(summary.mean))} data-bar-key={props.barKey} fill={paint.bar} fillOpacity={style.barOpacity} stroke={paint.outline} strokeWidth={style.outlineWidth} style={onSelect?{cursor:'pointer'}:undefined} onClick={onSelect&&first?()=>onSelect(first.run,first.sample):undefined}><title>{props.meanTitle}</title></rect>}
  {!swarm&&spread}
  {members.map((member,i)=><g key={`${member.run}:${member.sample}`}>
   {kind==='ct'&&<Wells member={member} x={x+offsets[i]} y={y} room={room} style={style} color={pointPaint(member)}/>}
   <LeftOutWells member={member} x={x+offsets[i]} y={y} room={room}/>
   {!technical&&<Culture member={member} x={x+offsets[i]} y={y} style={style} color={pointPaint(member)} kind={kind} ink={props.ink} selected={props.selected} onSelect={onSelect}/>}
  </g>)}
  {/* In a swarm the line would disappear behind the dots; a culture outside the middle still shows. */}
  {swarm&&spread}
 </g>
}
