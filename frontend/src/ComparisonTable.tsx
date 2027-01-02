import {useState} from 'react'
import {chooseControl,contextWarning,controlCondition,controlLabel,doseWarning,partialWarning,usedBy,type ComparisonControls,type ConditionRow} from './comparisonControls'
import {concentrationLabel} from './concentrations'
import {coverageNotes} from './controlGaps'

const plural=(count:number,word:string)=>`${count} ${word}${count===1?'':'s'}`
const CUSTOM='\u0000custom'
type Props={conditions:ConditionRow[];controls:ComparisonControls;onChange?:(controls:ComparisonControls)=>void;assays:string[];references:string[];exclusions?:Record<string,string>;short:(name:string)=>string}

/** One row per condition: what defines 1× for it. Read-only without onChange. */
export function ComparisonTable({conditions,controls,onChange,assays,references,exclusions,short}:Props) {
 const [custom,setCustom]=useState<string[]>([])
 // What a condition was compared with before another choice made it a control, to give back when that choice is undone.
 const [displaced,setDisplaced]=useState<ComparisonControls>({})
 const choose=(condition:string,samples:string[])=>{
  const change=chooseControl(controls,conditions,condition,samples,displaced)
  setDisplaced(change.displaced)
  onChange?.(change.controls)
 }
 return <div className="results-table-wrap"><table className="comparison-table"><thead><tr><th>Condition</th><th>Compare with</th><th>Check</th></tr></thead><tbody>{conditions.map(row=>{
  const chosen=controls[row.condition]??[],users=usedBy(controls,row),from=controlCondition(chosen,conditions)
  const individual=custom.includes(row.condition)||(chosen.length>0&&from===null)
  const isControl=users.length>0||from===row.condition
  const pick=(value:string)=>{
   if(value===CUSTOM){setCustom(current=>[...current,row.condition]);return}
   setCustom(current=>current.filter(name=>name!==row.condition))
   choose(row.condition,conditions.find(other=>other.condition===value)?.samples??[])
  }
  const toggle=(name:string,checked:boolean)=>choose(row.condition,checked?[...chosen,name]:chosen.filter(sample=>sample!==name))
  const {missing,excluded,noResult}=coverageNotes(row.rows,assays,references,exclusions),warnings=[contextWarning(row,chosen,conditions),doseWarning(row,chosen,conditions),partialWarning(chosen,conditions)].filter(warning=>warning!==null)
  const unused=isControl&&!users.length&&conditions.length>1
  const blocking=isControl&&missing.some(note=>references.includes(note.assay))
  return <tr key={row.condition} data-control={isControl||undefined}>
   <td><strong>{short(row.condition)}</strong><small>{[plural(row.samples.length,'culture'),...row.doses.map(concentrationLabel)].join(' · ')}</small></td>
   <td>{!onChange?<span>{isControl?'Control (1×)':controlLabel(chosen,conditions).split(' + ').map(short).join(' + ')||'Not chosen'}</span>
    :users.length>0&&!individual?<span className="control-role"><strong>Control (1×)</strong><small>for {users.map(short).join(', ')}</small></span>
    :<select aria-label={`Compare ${row.condition} with`} value={individual?CUSTOM:from??''} onChange={event=>pick(event.target.value)}>
     {!chosen.length&&<option value="">Choose a control…</option>}
     {conditions.map(other=><option key={other.condition} value={other.condition}>{other.condition===row.condition?'Nothing: this is a control (1×)':short(other.condition)}</option>)}
     <option value={CUSTOM}>Several conditions or individual samples…</option></select>}
    {onChange&&individual&&<div className="chip-options control-samples">{conditions.filter(other=>other.condition!==row.condition||isControl).flatMap(other=>other.samples).map(name=><label key={name} className="chip-option" title={name}><input type="checkbox" aria-label={`Use ${name} as control for ${row.condition}`} checked={chosen.includes(name)} onChange={event=>toggle(name,event.target.checked)}/><span>{short(name)}</span></label>)}</div>}
   </td>
   <td>{warnings.map(warning=><span key={warning} className="sample-warning">{warning}</span>)}
    {unused&&<span className="sample-warning">No condition is compared with this control.</span>}
    {missing.length>0&&<span className="sample-warning">{blocking&&<strong>Control: </strong>}{missing.map(note=>`${note.assay}: no usable Ct in ${plural(note.count,'sample')}`).join('; ')}</span>}
    {excluded.length>0&&<span className="sample-warning">{excluded.map(note=>`${note.assay}: wells excluded in ${plural(note.count,'culture')}`).join('; ')}</span>}
    {noResult&&<span className="sample-warning"><strong>No fold change: </strong>none of its cultures has a Ct for {references.length>1?`every reference gene (${references.join(' + ')})`:references[0]}.</span>}
    {!chosen.length&&<span className="sample-warning">Needs a control</span>}
    {!warnings.length&&!unused&&!missing.length&&!excluded.length&&chosen.length>0&&<span className="sample-ready">Ready</span>}</td>
  </tr>})}</tbody></table></div>
}
