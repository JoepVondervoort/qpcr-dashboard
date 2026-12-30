import type {CheckEntries} from './StatusBanner'
import {ReplicateCheck,SharedNames,type PlateChecks,type TestQuestion} from './OverviewChecks'
import {NumberingDetails} from './SampleNumbering'
import {splitChanges} from './replicateReading'

/** How the workbench read the plate, as checks that can be answered without leaving the results. */
export function plateCheckEntries(checks:PlateChecks,question?:TestQuestion):CheckEntries {
 const open=checks.splits.filter(split=>!split.confirmed),{suggestions,layouts,busy}=checks
 return {
  ...(open.length||question?{replicates:{actions:[],content:<ReplicateCheck checks={checks} splits={open} question={question}/>}}:{}),
  ...(suggestions.length?{shared:{actions:[{label:'Split into cultures',onClick:()=>checks.onSplit(splitChanges(suggestions,suggestions[0].wells_per_culture)),disabled:busy},{label:'Open plate layout',onClick:checks.onLayout}],content:<SharedNames suggestions={suggestions}/>}}:{}),
  ...(layouts.length?{numbered:{actions:[{label:'Give the samples their names',onClick:checks.onLayout},{label:'Undo numbering',onClick:checks.onUndoNumbering,disabled:busy}],content:<div className="check-content"><NumberingDetails layouts={layouts} busy={busy} onAnswer={checks.onAnswer} onLayout={checks.onLayout}/></div>}}:{}),
 }
}
