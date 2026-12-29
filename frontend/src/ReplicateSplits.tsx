import {useState} from 'react'
import type {RawRecord,ReplicateSplit} from './types'
import {arrangement,cultureWells,readings,splitChanges,splitPlace,wellChoices,type SplitChange} from './replicateReading'
import './replicateSplits.css'

export type {SplitChange}

type Actions={busy:boolean;records:RawRecord[];onSplit:(changes:SplitChange[])=>void;onConfirm:(run:string)=>void;onUndo:(run:string)=>void;onLayout:()=>void}
type Props=Actions&{splits:ReplicateSplit[];suggestions:ReplicateSplit[];runName:(id:string)=>string}

/** One name on the wells of several cultures: what the workbench assumed, and every way to correct it. */
export function ReplicateSplits({splits,suggestions,runName,...actions}:Props) {
 const runs=[...new Set([...splits,...suggestions].map(split=>split.run_id))]
 return <>{runs.map(run=><RunSplits key={run} run={run} title={runs.length>1?runName(run):''} splits={splits.filter(split=>split.run_id===run)} suggestions={suggestions.filter(split=>split.run_id===run)} {...actions}/>)}</>
}

/** The wells the workbench gave to each culture, to compare with the pipetting scheme. */
function CultureList({split,records}:{split:ReplicateSplit;records:RawRecord[]}) {
 return <ul className="culture-wells">{cultureWells(split,records).map(({name,wells})=><li key={name}><span>{name.startsWith(split.sample)?name.slice(split.sample.length)||name:name}</span> {wells}</li>)}</ul>
}

function SplitRow({split,...actions}:Pick<Actions,'busy'|'records'|'onSplit'>&{split:ReplicateSplit}) {
 const shapes=[split.shape,...(split.other_shapes??[])]
 return <tr>
  <td>{split.sample}{split.plate&&<small>{split.plate}</small>}</td>
  <td><select aria-label={`qPCR wells per culture for ${split.sample}`} disabled={actions.busy} value={split.edited?'':split.wells_per_culture} onChange={event=>actions.onSplit(splitChanges([split],Number(event.target.value)))}>
   {split.edited&&<option value="">Edited by hand</option>}{wellChoices(split.wells_per_gene).map(size=><option key={size} value={size}>{split.wells_per_gene/size} cultures × {size} {size===1?'well':'wells'}</option>)}</select></td>
  <td>{shapes.length>1&&!split.edited?<select aria-label={`Arrangement of the wells of one culture for ${split.sample}`} disabled={actions.busy} value={split.shape.join('x')} onChange={event=>actions.onSplit(splitChanges([split],split.wells_per_culture,event.target.value.split('x').map(Number) as [number,number]))}>
   {[...shapes].sort((a,b)=>a[0]-b[0]).map(shape=><option key={shape.join('x')} value={shape.join('x')}>{arrangement(shape)}</option>)}</select>:split.edited?'':arrangement(split.shape)}</td>
  <td><CultureList split={split} records={actions.records}/></td></tr>
}

/** What the wells were read as, per condition, with every way to change it. */
export function ReplicateEditor({run,splits,onConfirm,...actions}:Omit<Actions,'onConfirm'>&{run:string;splits:ReplicateSplit[];onConfirm?:()=>void}) {
 return <><div className="results-table-wrap"><table className="split-table"><thead><tr><th>Condition</th><th>Read as</th><th>One culture</th><th>Wells of each culture</th></tr></thead>
  <tbody>{splits.map(split=><SplitRow key={`${splitPlace(split)}:${split.sample}`} split={split} {...actions}/>)}</tbody></table></div>
  <div className="question-actions">{onConfirm&&<button disabled={actions.busy} onClick={onConfirm}>This is correct</button>}<button className="quiet-button" onClick={actions.onLayout}>Move individual wells</button><button className="quiet-button" disabled={actions.busy} onClick={()=>actions.onUndo(run)}>Undo the split</button></div></>
}

/** When other arrangements fit as well, the plate cannot tell which wells belong together: the scientist chooses. */
export function ArrangementQuestion({splits,busy,onSplit}:Pick<Actions,'busy'|'onSplit'>&{splits:ReplicateSplit[]}) {
 const open=splits.filter(split=>!split.edited&&split.other_shapes?.length)
 if(!open.length)return null
 const [first]=open,shapes=[first.shape,...(first.other_shapes??[])].sort((a,b)=>a[0]-b[0])
 const same=open.every(split=>split.shape.join('x')===first.shape.join('x'))
 const available=(shape:[number,number])=>open.filter(split=>[split.shape,...(split.other_shapes??[])].some(other=>other.join('x')===shape.join('x')))
 return <fieldset className="arrangement-question"><legend>How did you pipette the {first.wells_per_culture} wells of one culture?</legend>
  {shapes.map(shape=><label key={shape.join('x')}><input type="radio" name={`arrangement-${splitPlace(first)}`} disabled={busy} checked={same&&shape.join('x')===first.shape.join('x')} onChange={()=>onSplit(splitChanges(available(shape),first.wells_per_culture,shape))}/>{arrangement(shape)}</label>)}
  <p>More than one arrangement fits your plate, and it decides which wells are averaged together.</p></fieldset>
}

function RunSplits({run,title,splits,suggestions,...actions}:Actions&{run:string;title:string;splits:ReplicateSplit[];suggestions:ReplicateSplit[]}) {
 const [open,setOpen]=useState(false)
 const confirmed=splits.length>0&&splits.every(split=>split.confirmed)
 return <>
  {splits.length>0&&<section className="next-step replicate-splits" data-confirmed={confirmed||undefined} aria-label={`Replicates${title?` of ${title}`:''}`}>
   <div>{confirmed?<p className="split-confirmed"><strong>Replicates confirmed{title?` · ${title}`:''}:</strong> {readings(splits).map(entry=>entry.text).join('; ')} per condition</p>
    :<><p className="eyebrow">Assumed replicates{title?` · ${title}`:''}</p><h3>{readings(splits).map(entry=>entry.text).join('; ')}: is this right?</h3>
     <p>Each condition had one name on all its wells. The workbench read the separate cultures from their position on the plate and numbered them .1, .2, .3. The number of cultures is n. Fold changes are available now; p-values wait until you confirm.</p>
     <ArrangementQuestion splits={splits} busy={actions.busy} onSplit={actions.onSplit}/></>}
    <details className="split-editor" open={open} onToggle={event=>setOpen(event.currentTarget.open)}><summary>Check or change the wells of each culture</summary><ReplicateEditor run={run} splits={splits} {...actions} onConfirm={undefined}/></details></div>
   {!confirmed&&<div className="question-actions"><button disabled={actions.busy} onClick={()=>actions.onConfirm(run)}>This is correct</button></div>}
  </section>}
  {suggestions.length>0&&<section className="next-step replicate-splits" aria-label={`Shared sample names${title?` in ${title}`:''}`}>
   <div><p className="eyebrow">Shared sample names{title?` · ${title}`:''}</p><h3>Are these wells separate cultures?</h3>
    <ul>{readings(suggestions).map(entry=><li key={entry.text}><strong>{entry.samples.join(', ')}</strong>: {entry.text}?</li>)}</ul>
    <p>Splitting gives each culture its own dot and counts it in n. If the wells are one culture pipetted many times, confirm that under Plate layout instead.</p></div>
   <div className="question-actions"><button disabled={actions.busy} onClick={()=>actions.onSplit(splitChanges(suggestions,suggestions[0].wells_per_culture))}>Split into cultures</button><button className="quiet-button" onClick={actions.onLayout}>Open plate layout</button></div>
  </section>}
 </>
}
