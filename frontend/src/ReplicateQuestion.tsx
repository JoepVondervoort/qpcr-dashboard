import {useId} from 'react'
import {ANSWERS,culturesText,pairing,type Answer,type Compared} from './replicateQuestion'
import './replicateQuestion.css'

type Props={compared:Compared[];answer:Answer;onAnswer:(answer:Answer)=>void;short?:(sample:string)=>string;disabled?:boolean}

/** Who is compared with whom in a paired test, so that a wrong replicate number is seen before it counts. */
function PairTable({compared,short}:{compared:Compared[];short:(sample:string)=>string}) {
 return <div className="results-table-wrap"><table className="pair-table"><caption>Each culture and the control culture it is paired with</caption><thead><tr><th>Condition</th><th>Pairs</th></tr></thead><tbody>{compared.map(({condition,own,controls},i)=>{
  const {pairs,unpaired,problem}=pairing(own,controls)
  return <tr key={`${condition}:${i}`}><td>{condition}</td><td>{pairs.length>0&&<ul>{pairs.map(([one,other])=><li key={one}>{short(one)} with {short(other)}</li>)}</ul>}{problem&&<p className="pair-problem">No paired test: {problem}</p>}{unpaired.length>0&&<p className="pair-problem">Without a partner, so not in the test: {unpaired.map(short).join(', ')}.</p>}</td></tr>})}</tbody></table></div>
}

/** The one thing the app cannot read from a plate: whether replicates belong together across conditions. */
export function ReplicateQuestion({compared,answer,onAnswer,short=name=>name,disabled=false}:Props) {
 const name=useId(),counts=culturesText(compared)
 return <fieldset className="shared-replicates"><legend>What does replicate 1 of one condition share with replicate 1 of another?</legend>
  {counts&&<p className="replicate-counts">{counts}: this is n, or less for a gene without a Ct in some of them. The qPCR wells of a culture are averaged first.</p>}
  {ANSWERS.map(({value,label,detail})=><label key={value}><input type="radio" name={name} disabled={disabled} checked={answer===value} onChange={()=>onAnswer(value)}/><span><strong>{label}</strong><small>{detail}</small></span></label>)}
  {answer==='paired'&&compared.length>0&&<PairTable compared={compared} short={short}/>}
 </fieldset>
}
