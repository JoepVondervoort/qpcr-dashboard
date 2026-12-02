import {useState,type ReactNode} from 'react'
import type {Experiment,ExperimentDesign,Run} from './types'
import {sharedPrefix,withoutPrefix} from './sampleNames'
import {sampleAnnotation} from './plotData'
import {concentrationSetup} from './concentrations'
import {comparisonPreview,controlChoices,missingMeasurements,setupSamples} from './setupSamples'

type Config={targetAssay:string;referenceAssays:string[];baselineSample:string}
export type NormalizationProps={
 experiment:Experiment;runs:Run[];selectedRunId:string;onSelectRun:(id:string)=>void
 assayOptions:string[];sampleOptions:string[];analyseAll:boolean;onAnalyseAll:(value:boolean)=>void
 config:Config;onTarget:(assay:string)=>void;onReference:(assay:string,checked:boolean)=>void
 baselineSamples:string[];onBaseline:(sample:string,checked:boolean)=>void;onBaselineSelection:(samples:string[])=>void
 technicalSamples:string[];sampleGroups:Record<string,string>;excludedSamples:Record<string,string>;onExclusion:(sample:string,reason:string)=>void
 hitThreshold:number;onThreshold:(value:number)=>void;statisticsMethod:string;onMethod:(method:string)=>void
 assumptionsConfirmed:boolean;onAssumptions:(value:boolean)=>void
 issues:string[];continueIssues:string[];analysisError:string;busy:boolean;onCalculate:()=>void
 draftDirty:boolean;onRestore:()=>Promise<void>;onBack:()=>void;onContinue:()=>Promise<void>
 mode:'comparisons'|'review';design?:ExperimentDesign;designEditor:ReactNode
}
const caseless=(a:string,b:string)=>a.localeCompare(b,undefined,{sensitivity:'base',numeric:true})
const sameNames=(one:string[],two:string[])=>one.length===two.length&&one.every(name=>two.includes(name))

export function NormalizationStep(p:NormalizationProps) {
 const [saving,setSaving]=useState(false),[error,setError]=useState(''),[manualRun,setManualRun]=useState<string|null>(null)
 const [advanced,setAdvanced]=useState({run:p.selectedRunId,open:p.statisticsMethod==='welch'})
 const advancedOpen=advanced.run===p.selectedRunId?advanced.open:p.statisticsMethod==='welch'
 const review=p.mode==='review',design=p.design??p.experiment.experiment_design
 const biological=p.sampleOptions.filter(sample=>!p.technicalSamples.includes(sample))
 const prefix=sharedPrefix(biological),short=(sample:string)=>withoutPrefix(sample,prefix)
 const targets=p.assayOptions.filter(assay=>!p.config.referenceAssays.includes(assay))
 const analysed=p.analyseAll?targets:p.config.targetAssay?[p.config.targetAssay]:[]
 const eligible=setupSamples(p.experiment,p.experiment.sample_instances??{}).filter(row=>row.run===p.selectedRunId&&row.metadata.role!=='technical_control'&&!Object.hasOwn(p.excludedSamples,row.name))
 const choices=controlChoices(eligible,prefix)
 const selectedChoice=choices.find(choice=>sameNames(choice.samples,p.baselineSamples))
 const choiceValue=manualRun===p.selectedRunId?'custom':selectedChoice?.key??(p.baselineSamples.length?'custom':'')
 const doses=concentrationSetup(eligible.map(row=>row.name),p.baselineSamples,name=>sampleAnnotation(p.experiment.sample_instances,p.selectedRunId,name))
 const preview=comparisonPreview(eligible,p.baselineSamples,[...new Set([...analysed,...p.config.referenceAssays])],p.experiment.measurement_exclusions)
 const referenceCoverage=missingMeasurements(eligible,p.assayOptions,p.experiment.measurement_exclusions)
 const missingControlReferences=preview.flatMap(group=>group.missingControlValues.map(row=>({...row,assays:row.assays.filter(assay=>p.config.referenceAssays.includes(assay))}))).filter(row=>row.assays.length>0)
 const referenceIssues=missingControlReferences.length?[`Selected comparison controls are missing reference measurements: ${missingControlReferences.map(row=>`${short(row.sample)} (${row.assays.join(', ')})`).join('; ')}. Every selected reference gene is required in each comparison control. Review the reference genes or control selection before calculating.`]:[]
 const controlSummary=doses.groups.length?doses.groups.map(group=>`${group.value} nM: ${group.controls.length} control${group.controls.length===1?'':'s'}`).join(' · '):`${p.baselineSamples.length} comparison control${p.baselineSamples.length===1?'':'s'}`
 const run=p.runs.find(value=>value.id===p.selectedRunId)
 const welchBlocked=Boolean(design&&['paired','blocked','repeated'].includes(design.design_type))
 async function next(){setSaving(true);setError('');try{await p.onContinue()}catch(reason){setError(reason instanceof Error?reason.message:'Could not save your setup. Your choices are still here.')}finally{setSaving(false)}}
 const issues=[...(review?p.issues:p.continueIssues),...referenceIssues]
 return <section className={`setup-step normalization-step ${review?'setup-review':'setup-comparisons'}`}>
  <div className="setup-section-heading"><div><h3>{review?'Review your analysis':'Choose what to compare'}</h3><p>{review?'Check the comparison groups and reference genes, then calculate a new saved result.':'Choose comparison controls and reference genes. The preview shows exactly which samples will be compared.'}</p></div></div>
  {!review&&p.runs.length>1?<label className="setup-run-select">Instrument run<select aria-label="Analysis run" value={p.selectedRunId} onChange={event=>p.onSelectRun(event.target.value)}>{p.runs.map(value=><option key={value.id} value={value.id}>{value.name}</option>)}</select></label>:<p className="setup-run-context"><span>Run</span> {run?.name??'Choose a run'}{p.runs.length>1?' · runs are analysed separately':''}</p>}
  {review?<div className="analysis-review-facts">
   <div><span>Genes to analyse</span><strong>{analysed.join(', ')||'None selected'}</strong></div>
   <div><span>Reference genes</span><strong>{p.config.referenceAssays.join(' + ')||'None selected'}</strong></div>
   <div><span>Comparison controls</span><strong>{selectedChoice?.label??'Individually selected samples'}</strong><small>{controlSummary}</small></div>
   <div><span>Statistics</span><strong>{p.statisticsMethod==='welch'?'Independent Welch comparisons + Holm correction':'Descriptive results; no significance tests'}</strong></div>
  </div>:<>
   <div className="setup-choice-grid">
    <div className="comparison-control-choice"><label>Compare treatments with<select aria-label="Compare treatments with" value={choiceValue} onChange={event=>{setError('');if(event.target.value==='custom'){setManualRun(p.selectedRunId);return}setManualRun(null);p.onBaselineSelection(choices.find(choice=>choice.key===event.target.value)?.samples??[])}}><option value="">Choose comparison controls</option>{choices.map(choice=><option key={choice.key} value={choice.key}>{choice.label}</option>)}<option value="custom">Choose individual samples…</option></select></label><p className="setup-hint">Suggested groups come from sample names. Confirm the control choice in the preview below.</p>{doses.groups.length>0&&<p className="matching-rule">Matched automatically by concentration · doses stay separate</p>}</div>
    <fieldset className="selection-group"><legend>Reference genes <small>{p.config.referenceAssays.length} selected</small></legend><p className="setup-hint">Housekeeping genes used for normalization. Confirm the genes specified in your protocol. A name match suggests a reference; it does not validate its measurements or stability.</p><div className="chip-options">{[...p.assayOptions].sort(caseless).filter(assay=>p.analyseAll||assay!==p.config.targetAssay).map(assay=><label key={assay} className="chip-option"><input type="checkbox" aria-label={`Use ${assay} as reference`} checked={p.config.referenceAssays.includes(assay)} onChange={event=>p.onReference(assay,event.target.checked)}/><span>{assay}{referenceCoverage.some(note=>note.assay===assay)&&<small className="reference-missing">No usable Ct in {referenceCoverage.find(note=>note.assay===assay)?.count}/{eligible.length} samples</small>}</span></label>)}</div></fieldset>
   </div>
   <details className="individual-control-choice" open={choiceValue==='custom'?true:undefined}><summary>Choose individual comparison controls</summary><p>Only biological samples can define the comparison baseline. QC / no-template controls are excluded.</p><div className="chip-options">{[...biological].sort(caseless).map(sample=>{const excluded=Object.hasOwn(p.excludedSamples,sample);return <label key={sample} className="chip-option" title={sample}><input type="checkbox" aria-label={`Use ${sample} as baseline`} checked={p.baselineSamples.includes(sample)} disabled={excluded&&!p.baselineSamples.includes(sample)} onChange={event=>{setManualRun(p.selectedRunId);p.onBaseline(sample,event.target.checked)}}/><span>{short(sample)}{excluded?' · excluded':''}</span></label>})}</div></details>
  </>}

  <div className="comparison-preview concentration-matching"><div className="setup-subheading"><h4>Comparison preview</h4>{doses.groups.length>0&&<span>Same concentration only</span>}</div>
   <div className="results-table-wrap"><table><thead><tr><th>{doses.groups.length?'Concentration':'Samples'}</th><th>Treatments</th><th>Compare with</th><th>Check</th></tr></thead><tbody>{preview.map(group=><tr key={group.key}>
    <td>{group.label}</td><td>{group.treatments.length?group.treatments.map(treatment=><span className="comparison-treatment" key={treatment.key}>{treatment.label}{treatment.context?` · ${treatment.context}`:''} <small>({treatment.count} sample{treatment.count===1?'':'s'})</small></span>):<span className="muted-text">Controls only</span>}</td>
    <td>{group.controls.length?<><strong>{group.controlLabels.join(' + ')}</strong><small>{group.controls.length} comparison control{group.controls.length===1?'':'s'}</small><details className="control-provenance"><summary>Sample names</summary><ul>{group.controls.map(name=><li key={name}>{short(name)}{group.missingControlValues.some(row=>row.sample===name)&&<span className="sample-warning"> · No usable {group.missingControlValues.find(row=>row.sample===name)?.assays.join(', ')} Ct</span>}</li>)}</ul></details></>:<span className="sample-warning">Choose matching controls</span>}</td>
    <td>{group.missingControls.length>0&&<div className="sample-warning"><strong>Comparison controls:</strong> {group.missingControls.map(note=>`${note.assay}: no usable Ct in ${note.count} control${note.count===1?'':'s'}`).join('; ')}</div>}{group.missingTreatments.length>0&&<div className="sample-warning"><strong>Treatments:</strong> {group.missingTreatments.map(note=>`${note.assay}: no usable Ct in ${note.count} sample${note.count===1?'':'s'}`).join('; ')}</div>}{!group.missing.length&&group.controls.length>0&&<span className="sample-ready">Controls matched; required measurements available</span>}{!group.controls.length&&<span className="sample-warning">Needs a control</span>}</td>
   </tr>)}</tbody></table></div>
   {doses.missing.length>0&&<p className="sample-warning">Some samples have no concentration. Enter their dose in Check samples.</p>}
  </div>

  {review?<div className="review-explanation"><p><strong>{analysed.join(', ')||'The selected genes'}</strong> will be normalized to <strong>{p.config.referenceAssays.join(' + ')||'the selected reference genes'}</strong>. {doses.groups.length?'Each concentration will use only its own selected comparison controls.':'Each treatment will use the selected comparison controls in this run.'}</p><p>Treatments with missing required measurements stay incomplete. Missing selected reference measurements in comparison controls block calculation. Saving a new calculation keeps earlier results in History.</p>{Object.keys(p.excludedSamples).length>0&&<p>{Object.keys(p.excludedSamples).length} sample(s) excluded with recorded reasons.</p>}</div>:<>
   <div className="setup-target-choice">{targets.length===1&&p.analyseAll?<p><span>Gene to analyse</span><strong>{targets[0]}</strong></p>:<><label className="inline-check"><input aria-label="Calculate every non-reference gene" type="checkbox" checked={p.analyseAll} onChange={event=>p.onAnalyseAll(event.target.checked)}/>Analyse all non-reference genes ({targets.length})</label>{!p.analyseAll&&<label className="target-select">Target gene<select aria-label="Target assay" value={p.config.targetAssay} onChange={event=>p.onTarget(event.target.value)}><option value="">Select a target</option>{[...p.assayOptions].filter(assay=>!p.config.referenceAssays.includes(assay)).sort(caseless).map(assay=><option key={assay}>{assay}</option>)}</select></label>}</>}</div>
   <details className="setup-advanced" open={advancedOpen} onToggle={event=>setAdvanced({run:p.selectedRunId,open:event.currentTarget.open})}><summary>Advanced settings</summary>
    <div className="setup-columns"><label>Screening fold-change threshold<input type="number" min="0.01" step="0.1" value={p.hitThreshold} onChange={event=>p.onThreshold(Number(event.target.value))}/></label><label>Statistical approach<select aria-label="Statistical approach" value={p.statisticsMethod} onChange={event=>{setAdvanced({run:p.selectedRunId,open:true});p.onMethod(event.target.value)}}><option value="descriptive">Descriptive results</option><option disabled={welchBlocked} value="welch">Independent Welch comparisons + Holm</option></select></label></div>
    <p className="setup-hint">Significance tests require a confirmed independent-group design and justified distribution assumptions. Descriptive results are available without those confirmations.</p>
    {p.designEditor}
    {p.statisticsMethod==='welch'&&<label className="confirmation"><input type="checkbox" checked={p.assumptionsConfirmed} onChange={event=>p.onAssumptions(event.target.checked)}/>I confirm independent biological groups (no pairing, repeated samples or unmodelled blocks), and that a normal-population mean comparison is justified. Small-n tests are exploratory.</label>}
    <details className="setup-sample-exclusions"><summary>Exclude individual samples</summary><p>Enter a reason to exclude a sample from this calculation. Its original measurements are preserved. Sample roles can be corrected in Check samples.</p><div className="results-table-wrap"><table><thead><tr><th>Sample</th><th>Exclusion reason</th></tr></thead><tbody>{biological.map(sample=><tr key={sample}><td title={sample}>{short(sample)}</td><td><input aria-label={`Exclusion reason for ${sample}`} value={p.excludedSamples[sample]??''} placeholder="Blank = include" onChange={event=>p.onExclusion(sample,event.target.value)}/></td></tr>)}</tbody></table></div></details>
    {p.draftDirty&&<button className="text-button" onClick={()=>{setError('');void p.onRestore().catch(reason=>setError(reason instanceof Error?reason.message:'Could not restore the saved setup.'))}}>Restore saved setup</button>}
   </details>
  </>}
  {(issues.length>0||error||p.analysisError)&&<div className="setup-summary needs-input" role="alert">{(error||p.analysisError)&&<p>{error||p.analysisError}</p>}{issues.length>0&&<><h4>{review?'Before you calculate':'Before you continue'}</h4><ul>{issues.map(issue=><li key={issue}>{issue}</li>)}</ul></>}</div>}
  <footer className="setup-footer"><button className="text-button" disabled={saving||p.busy} onClick={p.onBack}>Back</button><div><span>{review?controlSummary:'Your choices are saved when you continue.'}</span>{review?<button className="run-button" disabled={p.busy||issues.length>0} onClick={p.onCalculate}>{p.busy?'Calculating…':'Calculate expression'}</button>:<button disabled={saving||issues.length>0} onClick={()=>void next()}>{saving?'Saving…':'Save and continue'}</button>}</div></footer>
 </section>
}
