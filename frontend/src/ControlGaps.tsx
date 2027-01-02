import type {ControlGap} from './controlGaps'
import {countText} from './excludedWells'
import './excludeWells.css'

type Props={gaps:ControlGap[];short:(name:string)=>string;busy:boolean;onExclude:(gap:ControlGap)=>void}
const cultures=(count:number)=>`${count} culture${count===1?'':'s'}`

/** Why the calculation cannot use this control as it is, and what can be done when excluding its wells does not help. */
function problem({assay,reference,control,samples,wells,left,total,later}:ControlGap,short:Props['short']):string {
 const who=samples.map(short).join(', ')
 if(!reference){
  // What happens when nothing is changed: a later time point, where there is one, or no result for this gene.
  const asItIs=later?`${assay} is compared with a later time point if one has it in every culture, and otherwise gets no fold change`:`${assay} gets no fold change`
  if(!left)return `No culture of the control ${control} has a Ct for ${assay} that is used: its wells were excluded in ${who}. As it is, ${asItIs}. To change that, include wells again in step 1 or choose another control.`
  const lead=`${assay} has no Ct in ${who}, a control culture.`
  return wells.length?`${lead} Until you decide, ${asItIs}.`:`${lead} As it is, ${asItIs}. Not all of these cultures have wells to exclude: choose the other control cultures instead.`
 }
 if(!wells.length&&left===0)return `No culture of the control ${control} has a Ct for every reference gene that is ticked. Untick a reference gene, include excluded wells again in step 1, or choose another control.`
 const lead=`The reference gene ${assay} has no Ct in ${who}, a control culture.`
 if(!wells.length)return `${lead} There are no wells to exclude: choose the other control cultures, or untick ${assay}.`
 return left?`${lead} Exclude these wells, untick ${assay}, or choose another control.`:`${lead} No culture of ${control} (${cultures(total)}) has a Ct for every reference gene that is ticked: untick a reference gene or choose another control.`
}

export function ControlGaps({gaps,short,busy,onExclude}:Props) {
 return <ul className="control-gaps">{gaps.map(gap=><li key={gap.key}><p>{problem(gap,short)}</p>
  {gap.left>0&&gap.wells.length>0&&<div className="question-actions"><button type="button" className="quiet-button" disabled={busy} onClick={()=>onExclude(gap)}>Exclude these {countText(gap.wells)}</button>
   <span className="setup-hint">{gap.reference?'The':`For ${gap.assay} the`} control then uses {gap.left} of its {cultures(gap.total)}.{!gap.reference&&' No Ct can also mean that the gene is hardly expressed: exclude only when the measurement failed.'}</span></div>}</li>)}</ul>
}
