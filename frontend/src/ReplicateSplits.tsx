import {useState} from 'react'
import type {ReplicateSplit} from './types'
import {reading,readings,wellChoices} from './replicateReading'
import './replicateSplits.css'

export type SplitChange={run_id:string;plate:string|null;samples:string[];wells_per_culture:number}
const place=(split:ReplicateSplit)=>JSON.stringify([split.run_id,split.plate])
function byPlace(splits:ReplicateSplit[]):ReplicateSplit[][] {
 const places=new Map<string,ReplicateSplit[]>()
 for(const split of splits)places.set(place(split),[...(places.get(place(split))??[]),split])
 return [...places.values()]
}

type Props={splits:ReplicateSplit[];suggestions:ReplicateSplit[];busy:boolean;runName:(id:string)=>string;
 onSplit:(changes:SplitChange[])=>void;onConfirm:(run:string)=>void;onUndo:(run:string)=>void;onLayout:()=>void}

/** One name on the wells of several cultures: what the workbench assumed, and every way to correct it. */
export function ReplicateSplits({splits,suggestions,busy,runName,onSplit,onConfirm,onUndo,onLayout}:Props) {
 const runs=[...new Set([...splits,...suggestions].map(split=>split.run_id))]
 return <>{runs.map(run=><RunSplits key={run} title={runs.length>1?runName(run):''} splits={splits.filter(split=>split.run_id===run)} suggestions={suggestions.filter(split=>split.run_id===run)}
  busy={busy} onSplit={onSplit} onConfirm={()=>onConfirm(run)} onUndo={()=>onUndo(run)} onLayout={onLayout}/>)}</>
}

type RunProps={title:string;splits:ReplicateSplit[];suggestions:ReplicateSplit[];busy:boolean;onSplit:(changes:SplitChange[])=>void;onConfirm:()=>void;onUndo:()=>void;onLayout:()=>void}
function RunSplits({title,splits,suggestions,busy,onSplit,onConfirm,onUndo,onLayout}:RunProps) {
 const [open,setOpen]=useState(false)
 const confirmed=splits.length>0&&splits.every(split=>split.confirmed)
 const change=(members:ReplicateSplit[],wells:number)=>onSplit(byPlace(members).map(group=>({run_id:group[0].run_id,plate:group[0].plate,samples:group.map(split=>split.sample),wells_per_culture:wells})))
 const editor=<details className="split-editor" open={open} onToggle={event=>setOpen(event.currentTarget.open)}><summary>Change the replicates</summary>
  <table><thead><tr><th>Condition</th><th>Read as</th><th>qPCR wells per culture</th></tr></thead><tbody>{splits.map(split=><tr key={`${place(split)}:${split.sample}`}>
   <td>{split.sample}{split.plate&&<small>{split.plate}</small>}</td><td>{reading(split)}</td>
   <td><select aria-label={`qPCR wells per culture for ${split.sample}`} disabled={busy} value={split.edited?'':split.wells_per_culture} onChange={event=>change([split],Number(event.target.value))}>
    {split.edited&&<option value="">Edited by hand</option>}{wellChoices(split.wells_per_gene).map(size=><option key={size} value={size}>{size} ({split.wells_per_gene/size} cultures)</option>)}</select></td></tr>)}</tbody></table>
  <div className="question-actions"><button className="quiet-button" onClick={onLayout}>Move individual wells</button><button className="quiet-button" disabled={busy} onClick={onUndo}>Undo the split</button></div>
 </details>
 return <>
  {splits.length>0&&<section className="next-step replicate-splits" data-confirmed={confirmed||undefined} aria-label={`Biological replicates${title?` of ${title}`:''}`}>
   <div>{confirmed?<p className="split-confirmed"><strong>Replicates confirmed{title?` · ${title}`:''}:</strong> {readings(splits).map(entry=>entry.text).join('; ')} per condition</p>
    :<><p className="eyebrow">Assumed replicates{title?` · ${title}`:''}</p><h3>{readings(splits).map(entry=>entry.text).join('; ')}: is this right?</h3>
     <p>Each condition had one name on all its wells. The workbench read the separate cultures from their position on the plate and numbered them .1, .2, .3. The number of cultures is n. Fold changes are available now; p-values wait until you confirm.</p></>}
    {editor}</div>
   {!confirmed&&<div className="question-actions"><button disabled={busy} onClick={onConfirm}>This is correct</button></div>}
  </section>}
  {suggestions.length>0&&<section className="next-step replicate-splits" aria-label={`Shared sample names${title?` in ${title}`:''}`}>
   <div><p className="eyebrow">Shared sample names{title?` · ${title}`:''}</p><h3>Are these wells separate cultures?</h3>
    <ul>{readings(suggestions).map(entry=><li key={entry.text}><strong>{entry.samples.join(', ')}</strong>: {entry.text}?</li>)}</ul>
    <p>Splitting gives each culture its own point and counts it in n. If the wells are one culture pipetted many times, confirm that under Plate layout instead.</p></div>
   <div className="question-actions"><button disabled={busy} onClick={()=>onSplit(byPlace(suggestions).map(group=>({run_id:group[0].run_id,plate:group[0].plate,samples:group.map(split=>split.sample),wells_per_culture:group[0].wells_per_culture})))}>Split into cultures</button><button className="quiet-button" onClick={onLayout}>Open plate layout</button></div>
  </section>}
 </>
}
