import type {CheckEntries} from './StatusBanner'
import {ReplicateCheck,SharedNames,type PlateChecks} from './OverviewChecks'
import {NumberingDetails} from './SampleNumbering'
import {splitChanges} from './replicateReading'

/** How the workbench read the plate, as checks that can be answered without leaving the results. */
export function plateCheckEntries(checks:PlateChecks):CheckEntries {
 const open=checks.splits.filter(split=>!split.confirmed),{suggestions,layouts,busy}=checks
 const runs=[...new Set(open.map(split=>split.run_id))]
 return {
  ...(open.length?{replicates:{actions:runs.length===1?[{label:'This is correct',onClick:()=>checks.onConfirm(runs[0]),disabled:busy}]:[],content:<ReplicateCheck checks={checks} splits={open}/>}}:{}),
  ...(suggestions.length?{shared:{actions:[{label:'Split into cultures',onClick:()=>checks.onSplit(splitChanges(suggestions,suggestions[0].wells_per_culture)),disabled:busy},{label:'Open plate layout',onClick:checks.onLayout}],content:<SharedNames suggestions={suggestions}/>}}:{}),
  ...(layouts.length?{numbered:{actions:[{label:'Give the samples their names',onClick:checks.onLayout},{label:'Undo numbering',onClick:checks.onUndoNumbering,disabled:busy}],content:<div className="check-content"><NumberingDetails layouts={layouts} busy={busy} onAnswer={checks.onAnswer} onLayout={checks.onLayout}/></div>}}:{}),
 }
}
