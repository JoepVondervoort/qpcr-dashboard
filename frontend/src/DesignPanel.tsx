import type {ExperimentDesign} from './types'
import {EMPTY_DESIGN} from './replicateQuestion'

/** What the plate cannot tell about the experiment. Optional: it is recorded with every result. */
export function DesignPanel({value,draft,onDraftChange}:{value?:ExperimentDesign;draft:ExperimentDesign|null;onDraftChange:(design:ExperimentDesign|null)=>void}) {
 const design=draft??value??EMPTY_DESIGN
 const change=(changes:Partial<ExperimentDesign>)=>onDraftChange({...design,...changes})
 return <section className="design-panel"><h4>About the experiment</h4><p>Optional. These notes are saved with each result and stand in the Excel file, so changing them asks for a new calculation.</p><div className="design-grid">
  <label>Time measured from<input value={design.time_origin} placeholder="Transfection, differentiation, seeding…" onChange={event=>change({time_origin:event.target.value})}/></label>
  <label>One replicate is<input value={design.experimental_unit} placeholder="A separately transfected culture well, a donor…" onChange={event=>change({experimental_unit:event.target.value})}/></label></div>
  <details><summary>Notes on reference genes and primer efficiency</summary><label>Why these reference genes<textarea value={design.reference_validation_note} onChange={event=>change({reference_validation_note:event.target.value})}/></label><label>Primer efficiency<textarea value={design.efficiency_note} onChange={event=>change({efficiency_note:event.target.value})}/></label><p>Ct values alone show neither that a reference gene is stable nor how efficient the primers are.</p></details>
  {draft&&<button className="quiet-button" onClick={()=>onDraftChange(null)}>Discard these edits</button>}<p role="status">{draft?'These changes are saved when you go to step 3.':''}</p></section>
}
