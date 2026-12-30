import {useState} from 'react'
import type {AutoLayout,LayoutChange,RawRecord,ReplicateSplit} from './types'
import {ArrangementQuestion,ReplicateEditor,type SplitChange} from './ReplicateSplits'
import {readings} from './replicateReading'
import {ReplicateQuestion} from './ReplicateQuestion'
import type {Answer,Compared} from './replicateQuestion'

export type PlateChecks={splits:ReplicateSplit[];suggestions:ReplicateSplit[];layouts:AutoLayout[];records:RawRecord[];busy:boolean;runName:(id:string)=>string
 onSplit:(changes:SplitChange[])=>void;/** Confirms how these runs were read and, with an answer, which test fits. */onConfirm:(runs:string[],answer?:Answer)=>void;onUndo:(run:string)=>void;onLayout:()=>void;onUndoNumbering:()=>void;onAnswer:(change:LayoutChange,answer:string)=>void}

/** The comparisons that wait for an answer, and the answer on record. */
export type TestQuestion={compared:Compared[];answer:Answer;short:(sample:string)=>string}

/** The split and the question about it are confirmed together: one click, with everything it confirms in view. */
export function ReplicateCheck({checks,splits,question}:{checks:PlateChecks;splits:ReplicateSplit[];question?:TestQuestion}) {
 const [chosen,setChosen]=useState<Answer|null>(null)
 const runs=[...new Set(splits.map(split=>split.run_id))],answer=chosen??question?.answer
 return <div className="check-content">{splits.length>0&&<p>Each condition had one name on all its wells. The workbench read the separate cultures from their position on the plate. The number of cultures is n: fold changes are available now, and p-values wait until you confirm.</p>}
  {runs.map(run=>{const own=splits.filter(split=>split.run_id===run);return <div key={run}>{runs.length>1&&<h4>{checks.runName(run)}</h4>}
   <ArrangementQuestion splits={own} busy={checks.busy} onSplit={checks.onSplit}/>
   <ReplicateEditor run={run} splits={own} records={checks.records} busy={checks.busy} onSplit={checks.onSplit} onUndo={checks.onUndo} onLayout={checks.onLayout}/></div>})}
  {question&&<ReplicateQuestion compared={question.compared} answer={answer??'independent'} onAnswer={setChosen} short={question.short} disabled={checks.busy}/>}
  <div className="question-actions confirm-replicates"><button disabled={checks.busy} onClick={()=>checks.onConfirm(runs,question?answer:undefined)}>This is correct</button></div></div>
}

export function SharedNames({suggestions}:{suggestions:ReplicateSplit[]}) {
 return <div className="check-content"><ul>{readings(suggestions).map(entry=><li key={entry.text}><strong>{entry.samples.join(', ')}</strong>: {entry.text}?</li>)}</ul>
  <p>Splitting gives each culture its own dot and counts it in n. If the wells are one culture, pipetted many times, confirm that under Plate layout instead.</p></div>
}
