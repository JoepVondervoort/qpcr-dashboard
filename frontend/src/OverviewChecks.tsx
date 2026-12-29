import type {AutoLayout,LayoutChange,RawRecord,ReplicateSplit} from './types'
import {ArrangementQuestion,ReplicateEditor,type SplitChange} from './ReplicateSplits'
import {readings} from './replicateReading'

export type PlateChecks={splits:ReplicateSplit[];suggestions:ReplicateSplit[];layouts:AutoLayout[];records:RawRecord[];busy:boolean;runName:(id:string)=>string
 onSplit:(changes:SplitChange[])=>void;onConfirm:(run:string)=>void;onUndo:(run:string)=>void;onLayout:()=>void;onUndoNumbering:()=>void;onAnswer:(change:LayoutChange,answer:string)=>void}

export function ReplicateCheck({checks,splits}:{checks:PlateChecks;splits:ReplicateSplit[]}) {
 const runs=[...new Set(splits.map(split=>split.run_id))]
 return <div className="check-content"><p>Each condition had one name on all its wells. The workbench read the separate cultures from their position on the plate. The number of cultures is n: fold changes are available now, and p-values wait until you confirm.</p>
  {runs.map(run=>{const own=splits.filter(split=>split.run_id===run);return <div key={run}>{runs.length>1&&<h4>{checks.runName(run)}</h4>}
   <ArrangementQuestion splits={own} busy={checks.busy} onSplit={checks.onSplit}/>
   <ReplicateEditor run={run} splits={own} records={checks.records} busy={checks.busy} onSplit={checks.onSplit} onUndo={checks.onUndo} onLayout={checks.onLayout} onConfirm={runs.length>1?()=>checks.onConfirm(run):undefined}/></div>})}</div>
}

export function SharedNames({suggestions}:{suggestions:ReplicateSplit[]}) {
 return <div className="check-content"><ul>{readings(suggestions).map(entry=><li key={entry.text}><strong>{entry.samples.join(', ')}</strong>: {entry.text}?</li>)}</ul>
  <p>Splitting gives each culture its own dot and counts it in n. If the wells are one culture, pipetted many times, confirm that under Plate layout instead.</p></div>
}
