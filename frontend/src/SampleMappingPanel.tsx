import {useEffect,useState,type ReactNode} from 'react'
import type {Experiment,SampleMetadata} from './types'
import {sampleFactors} from './plotData'
import {withoutPrefix} from './sampleNames'
import {NameChecks,type ReplicateGroup} from './NameChecks'
import {concentrationSetup} from './concentrations'
import {missingMeasurements,sampleGroups,setupContext,setupPrefix,setupSamples,treatmentLabel,type SetupSample} from './setupSamples'

type Props={experiment:Experiment;annotations:Record<string,SampleMetadata>;onSave:(m:Record<string,SampleMetadata>)=>Promise<void>;onDirty?:(dirty:boolean)=>void;onContinue:()=>void;onLayout:()=>void;layoutIssue?:string;children?:ReactNode}
export function SampleMappingPanel({experiment,annotations,onSave,onDirty,onContinue,onLayout,layoutIssue,children}:Props) {
 const [draft,setDraft]=useState<Record<string,Partial<SampleMetadata>>>({}),[labels,setLabels]=useState<Record<string,string>>({})
 const [status,setStatus]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [query,setQuery]=useState(''),[runFilter,setRunFilter]=useState('all'),[selected,setSelected]=useState<string[]>([])
 const [bulkField,setBulkField]=useState('condition'),[bulkValue,setBulkValue]=useState(''),[replicateChoices,setReplicateChoices]=useState<string[]>([])
 const [replicateTouched,setReplicateTouched]=useState(false)
 const rows=setupSamples(experiment,annotations),prefix=setupPrefix(rows),questions=experiment.replicate_questions??{},checks=experiment.name_checks??{}
 useEffect(()=>()=>onDirty?.(false),[onDirty])
 function base(row:SetupSample):SampleMetadata {
  const question=questions[row.key]
  return question&&replicateChoices.includes(question.annotation.condition)?{...row.metadata,...question.annotation}:row.metadata
 }
 const metadata=(row:SetupSample):SampleMetadata=>({...base(row),...draft[row.key]})
 const groups=sampleGroups(rows.map(row=>({...row,metadata:base(row)})).filter(row=>row.metadata.role!=='technical_control'&&(runFilter==='all'||row.run===runFilter)))
 const technical=rows.filter(row=>metadata(row).role==='technical_control')
 const visibleRows=rows.filter(row=>(runFilter==='all'||row.run===runFilter)&&row.name.toLowerCase().includes(query.toLowerCase()))
 const runName=(id:string)=>experiment.parsed_summary?.runs?.find(run=>run.id===id)?.name??id
 const biological=rows.filter(row=>metadata(row).role!=='technical_control')
 const missingDoses=[...new Set(biological.map(row=>row.run))].flatMap(run=>concentrationSetup(biological.filter(row=>row.run===run).map(row=>row.key),[],key=>metadata(rows.find(row=>row.key===key)!)).missing)
 const invalid=Object.values(labels).some(label=>!label.trim())||biological.some(row=>!metadata(row).condition.trim()||(metadata(row).concentration_nm!=null&&(!Number.isFinite(metadata(row).concentration_nm)||metadata(row).concentration_nm!<0)))
 const issues=[...(layoutIssue?[layoutIssue]:[]),...(invalid?['Enter a treatment name and a valid non-negative concentration for each edited group.']:[]),...(missingDoses.length?['Some samples need a concentration. Enter the dose in nM, or correct their role under Individual samples & optional fields.']:[])]
 const dirty=Object.keys(draft).length>0||replicateTouched
 function edit(keys:string[],patch:Partial<SampleMetadata>){onDirty?.(true);setError('');setDraft(current=>{const next={...current};for(const key of keys)next[key]={...current[key],...patch};return next})}
 function editIndividual(key:string,patch:Partial<SampleMetadata>){if(patch.condition!==undefined||patch.series!==undefined)setLabels({});edit([key],patch)}
 function applyBulk(){
  const numeric=bulkField==='timepoint'||bulkField==='concentration_nm'
  edit(selected,numeric?{[bulkField]:bulkValue===''?null:Number(bulkValue)}:{[bulkField]:bulkValue})
  if(bulkField==='condition'||bulkField==='series')setLabels({})
  setStatus(`Updated ${selected.length} selected sample(s). Save and continue to apply.`)
 }
 const replicateGroups=[...rows.filter(row=>questions[row.key]).reduce((found,row)=>{
  const {annotation,note}=questions[row.key],group=found.get(annotation.condition)
  return found.set(annotation.condition,{condition:annotation.condition,names:[...(group?.names??[]),row.name],note:group?.note??note})
 },new Map<string,ReplicateGroup>()).values()].map(group=>({...group,names:[...new Set(group.names)]}))
 async function save(){
  if(issues.length)return
  setBusy(true);setError('')
  try{
   const values=Object.fromEntries(rows.filter(row=>draft[row.key]||checks[row.key]||questions[row.key]).map(row=>[row.key,metadata(row)]))
   if(Object.keys(values).length)await onSave(values)
   setDraft({});setLabels({});setReplicateChoices([]);setReplicateTouched(false);setSelected([]);onDirty?.(false);setStatus('Sample assignments saved.');onContinue()
  }catch(reason){setError(reason instanceof Error?reason.message:'Could not save sample assignments. Your edits are still here.')}
  finally{setBusy(false)}
 }
 function discard(){setDraft({});setLabels({});setReplicateChoices([]);setReplicateTouched(false);setSelected([]);onDirty?.(false);setError('');setStatus('Unsaved edits discarded.')}
 const otherChecks=Object.fromEntries(Object.entries(checks).filter(([key])=>!questions[key]))
 const timeShown=biological.some(row=>metadata(row).timepoint!=null)
 return <section className="sample-setup">
  <div className="setup-section-heading"><div><h3>Check your samples</h3><p>Review the treatments and doses read from the file. Expand a group to inspect its original sample names.</p></div><span className="detected-label">Detected from sample names</span></div>
  {prefix&&<p className="sample-context"><span>Shared sample context</span><strong title={prefix}>{prefix.replace(/[_-]+$/,'').replace(/_/g,' · ')}</strong></p>}
  {layoutIssue&&<div className="setup-notice needs-input"><p>{layoutIssue}</p><button className="quiet-button" disabled={dirty} title={dirty?'Discard sample edits before changing plate assignments.':undefined} onClick={onLayout}>Fix plate assignments</button></div>}
  <NameChecks checks={otherChecks} busy={busy} onConfirm={()=>{}} replicates={replicateGroups} selected={replicateChoices} deferred onReplicates={values=>{setReplicateChoices(values);setReplicateTouched(true);onDirty?.(true)}}/>
  {(experiment.parsed_summary?.runs?.length??0)>1&&<label className="setup-run-select">Run<select aria-label="Sample mapping run" value={runFilter} onChange={event=>setRunFilter(event.target.value)}><option value="all">All runs</option>{experiment.parsed_summary?.runs?.map(run=><option key={run.id} value={run.id}>{run.name}</option>)}</select></label>}
  <div className="grouped-samples-wrap"><table className="grouped-samples-table"><thead><tr><th>Treatment</th><th>Concentration (nM)</th>{timeShown&&<th>Time</th>}<th>Samples</th><th>Check</th></tr></thead><tbody>{groups.map(group=>{
   const first=group.samples[0],m=metadata(first),keys=group.samples.map(row=>row.key)
   const missing=missingMeasurements(group.samples,undefined,experiment.measurement_exclusions)
   return <tr key={group.key}>
    <td><input aria-label={`Treatment for group ${group.key}`} value={labels[group.key]??treatmentLabel(m,prefix)} onChange={event=>{const value=event.target.value;setLabels(current=>({...current,[group.key]:value}));edit(keys,{condition:prefix+value,series:prefix+value})}}/>{group.samples.some(row=>checks[row.key])&&<small className="name-check-badge" title={[...new Set(group.samples.map(row=>checks[row.key]).filter(Boolean))].join('; ')}>check</small>}{setupContext(m)&&<small>{setupContext(m)}</small>}{(experiment.parsed_summary?.runs?.length??0)>1&&<small>{runName(group.run)}</small>}</td>
    <td><input aria-label={`Concentration (nM) for group ${group.key}`} type="number" min="0" step="any" value={m.concentration_nm??''} placeholder="Not recorded" onChange={event=>edit(keys,{concentration_nm:event.target.value===''?null:Number(event.target.value)})}/></td>
    {timeShown&&<td><span>{m.timepoint==null?'Not recorded':`${m.timepoint} ${m.time_unit==='hour'?'hours':'days'}`}</span></td>}
    <td><details className="sample-group-members"><summary>{group.samples.length} sample{group.samples.length===1?'':'s'}</summary><ul>{group.samples.map(row=><li key={row.key} title={row.name}>{withoutPrefix(row.name,prefix)}</li>)}</ul></details></td>
    <td>{missing.length?<span className="sample-warning">{missing.map(note=>`${note.assay}: no usable Ct in ${note.count} sample${note.count===1?'':'s'}`).join('; ')}</span>:<span className="sample-ready">Samples identified</span>}</td>
   </tr>
  })}</tbody></table></div>
  {!groups.length&&!layoutIssue&&<p>No biological samples match this view. Check sample roles or choose another run.</p>}
  {technical.length>0&&<div className="setup-qc-note"><strong>QC / no-template controls</strong><span>{technical.map(row=>row.name).join(', ')}</span><p>Kept for quality review and excluded from expression calculations. These are separate from scrambled comparison controls.</p></div>}
  <details className="sample-details-editor setup-advanced"><summary>Individual samples &amp; optional fields</summary>
   <p>Use this editor for individual corrections, cell lines, time points, replicate labels and biological-unit IDs. Dose values are in nM: 0.05 µM = 50 nM.</p>
   <div className="mapping-toolbar"><label>Find sample<input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Original sample name…"/></label><button className="quiet-button" onClick={()=>setSelected(visibleRows.map(row=>row.key))}>Select visible ({visibleRows.length})</button>{selected.length>0&&<button className="text-button" onClick={()=>setSelected([])}>Clear selection</button>}</div>
   {selected.length>0&&<div className="mapping-bulk"><strong>{selected.length} selected</strong><label>Set field<select aria-label="Bulk field" value={bulkField} onChange={event=>{setBulkField(event.target.value);setBulkValue(event.target.value==='role'?'biological':event.target.value==='time_unit'?'day':'')}}><option value="condition">Treatment / condition</option><option value="series">Time-course label</option><option value="cell_line">Cell line</option><option value="confluency">Confluency</option><option value="concentration_nm">Concentration (nM)</option><option value="timepoint">Time</option><option value="time_unit">Time unit</option><option value="role">Sample role</option></select></label><label>Value{bulkField==='role'?<select aria-label="Bulk value" value={bulkValue} onChange={event=>setBulkValue(event.target.value)}><option value="biological">Sample</option><option value="technical_control">QC / no-template control</option></select>:bulkField==='time_unit'?<select aria-label="Bulk value" value={bulkValue} onChange={event=>setBulkValue(event.target.value)}><option value="day">Days</option><option value="hour">Hours</option></select>:<input aria-label="Bulk value" type={bulkField==='timepoint'||bulkField==='concentration_nm'?'number':'text'} step="any" value={bulkValue} onChange={event=>setBulkValue(event.target.value)}/>}</label><button className="quiet-button" disabled={(bulkField==='timepoint'||bulkField==='concentration_nm')&&bulkValue!==''&&(!Number.isFinite(Number(bulkValue))||(bulkField==='concentration_nm'&&Number(bulkValue)<0))} onClick={applyBulk}>Apply to selected</button></div>}
   <div className="results-table-wrap"><table className="individual-samples-table"><thead><tr><th>Select</th><th>Original sample</th><th>Role</th><th>Concentration (nM)</th><th>Treatment / condition</th><th>Time-course label</th><th>Cell line</th><th>Confluency</th><th>Time</th><th>Unit</th><th>Replicate label</th><th>Biological unit ID</th></tr></thead><tbody>{visibleRows.map(row=>{
    const m=metadata(row)
    return <tr key={row.key}><td><input type="checkbox" aria-label={`Select ${row.name} in ${runName(row.run)}`} checked={selected.includes(row.key)} onChange={event=>setSelected(current=>event.target.checked?[...current,row.key]:current.filter(key=>key!==row.key))}/></td>
     <td title={row.name}>{withoutPrefix(row.name,prefix)}{(experiment.parsed_summary?.runs?.length??0)>1&&<small>{runName(row.run)}</small>}</td>
     <td><select aria-label={`Role for instance ${row.key}`} value={m.role??'biological'} onChange={event=>editIndividual(row.key,{role:event.target.value as 'biological'|'technical_control'})}><option value="biological">Sample</option><option value="technical_control">QC / no-template control</option></select></td>
     <td><input aria-label={`Concentration (nM) for instance ${row.key}`} type="number" min="0" step="any" value={m.concentration_nm??''} onChange={event=>editIndividual(row.key,{concentration_nm:event.target.value===''?null:Number(event.target.value)})}/></td>
     <td><input aria-label={`Condition for instance ${row.key}`} value={m.condition} onChange={event=>editIndividual(row.key,{condition:event.target.value})}/></td>
     <td><input aria-label={`Series for instance ${row.key}`} value={m.series} onChange={event=>editIndividual(row.key,{series:event.target.value})}/></td>
     <td><input aria-label={`Cell line for instance ${row.key}`} value={sampleFactors(m).cell_line} onChange={event=>editIndividual(row.key,{cell_line:event.target.value})}/></td>
     <td><input aria-label={`Confluency for instance ${row.key}`} value={sampleFactors(m).confluency} onChange={event=>editIndividual(row.key,{confluency:event.target.value})}/></td>
     <td><input aria-label={`Time for instance ${row.key}`} type="number" step="any" value={m.timepoint??''} onChange={event=>editIndividual(row.key,{timepoint:event.target.value===''?null:Number(event.target.value)})}/></td>
     <td><select aria-label={`Time unit for instance ${row.key}`} value={m.time_unit} onChange={event=>editIndividual(row.key,{time_unit:event.target.value as 'day'|'hour'})}><option value="day">Days</option><option value="hour">Hours</option></select></td>
     <td><input aria-label={`Replicate for instance ${row.key}`} value={m.replicate} onChange={event=>editIndividual(row.key,{replicate:event.target.value})}/></td>
     <td><input aria-label={`Biological unit for instance ${row.key}`} value={m.biological_unit_id??''} onChange={event=>editIndividual(row.key,{biological_unit_id:event.target.value})}/></td>
    </tr>
   })}</tbody></table></div>
  </details>
  {children}
  {(error||issues.length>0)&&<div className="setup-notice needs-input" role="alert">{error&&<p>{error}</p>}{issues.length>0&&<ul>{issues.map(issue=><li key={issue}>{issue}</li>)}</ul>}</div>}
  <footer className="setup-footer"><span role="status">{dirty?'Changes will be saved when you continue.':status||'Sample names suggest assignments; they do not establish biological independence.'}</span><div>{dirty&&<button className="text-button" onClick={discard}>Discard edits</button>}<button disabled={busy||issues.length>0} onClick={()=>void save()}>{busy?'Saving…':'Save and continue'}</button></div></footer>
 </section>
}
