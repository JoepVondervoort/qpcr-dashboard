import {useId,useState} from 'react'
import {countText,excludeWells,includeWells,suggestedReason,type ExclusionChange,type Exclusions} from './excludedWells'
import type {WellRow} from './plateCheck'

const REASONS=['Mastermix only','No Ct','Pipetting error','Bubble in the well','Outlier']
type Props={rows:WellRow[];saved:Exclusions;busy:boolean;onSave:(change:ExclusionChange)=>void;onClose:()=>void}

/** What to do with the wells picked on the plate below it. It keeps its height, so that the plate does not move during a drag. */
export function ExcludePanel({rows,saved,busy,onSave,onClose}:Props) {
 const [typed,setTyped]=useState<string|null>(null),list=useId(),reason=typed??suggestedReason(rows)
 const out=rows.filter(row=>Object.hasOwn(saved,row.id)),used=rows.filter(row=>!Object.hasOwn(saved,row.id))
 const ready=used.length>0&&Boolean(reason.trim())
 return <section className="exclude-panel" aria-label="Exclude wells">
  <p role="status">{rows.length?<><strong>{countText(rows)} chosen.</strong> Click one again to let it go.</>:'Click the wells to exclude, or drag across several.'}</p>
  <label>Reason<input list={list} value={reason} placeholder="For example: mastermix only" onChange={event=>setTyped(event.target.value)}/></label>
  <datalist id={list}>{REASONS.map(text=><option key={text} value={text}/>)}</datalist>
  <div className="question-actions">
   {(used.length>0||!out.length)&&<button type="button" disabled={busy||!ready} title={used.length&&!ready?'Give a reason first: it is saved with your results.':undefined} onClick={()=>onSave(excludeWells(saved,used,reason))}>Exclude {used.length?countText(used):'wells'}</button>}
   {out.length>0&&<button type="button" className="quiet-button" disabled={busy} onClick={()=>onSave(includeWells(saved,out))}>Include {countText(out)} again</button>}
   <button type="button" className="text-button" onClick={onClose}>Cancel</button></div>
 </section>
}
