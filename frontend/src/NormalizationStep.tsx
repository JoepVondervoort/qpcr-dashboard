import {useState,type ReactNode} from 'react'
import type {Experiment,ExperimentDesign,Run} from './types'
import {sharedPrefix,withoutPrefix} from './sampleNames'
import {ComparisonTable} from './ComparisonTable'
import {ControlGaps} from './ControlGaps'
import {controlGaps,stopsCalculation,type ControlGap} from './controlGaps'
import {NO_CT,excludeWells,type ExclusionChange} from './excludedWells'
import {fillControls,sameControls,usedBy,type ComparisonControls,type ConditionRow} from './comparisonControls'
import {ReplicateQuestion} from './ReplicateQuestion'
import {answerOf,comparedInSetup,isAnswered,testOf,type Answer} from './replicateQuestion'
import {controlChoices,missingMeasurements} from './setupSamples'

type Config={targetAssay:string;referenceAssays:string[];baselineSample:string}
export type NormalizationProps={
 experiment:Experiment;runs:Run[];selectedRunId:string;onSelectRun:(id:string)=>void
 assayOptions:string[];sampleOptions:string[];analyseAll:boolean;onAnalyseAll:(value:boolean)=>void
 config:Config;onTarget:(assay:string)=>void;onReference:(assay:string,checked:boolean)=>void
 conditions:ConditionRow[];controls:ComparisonControls;onControls:(controls:ComparisonControls)=>void
 technicalSamples:string[];sampleGroups:Record<string,string>;excludedSamples:Record<string,string>;onExclusion:(sample:string,reason:string)=>void;exclusionsToCheck:string[]
 onExcludeWells:(change:ExclusionChange)=>Promise<void>
 hitThreshold:number;onThreshold:(value:number)=>void
 /** The design with unsaved edits, how the plate was read while that is not confirmed, and the answer about the replicates. */
 design?:ExperimentDesign;openReading:string;onAnswer:(answer:Answer)=>void;onConfirmReplicates:(answer:Answer)=>void
 issues:string[];continueIssues:string[];analysisError:string;busy:boolean;/** The replicates are being saved. */confirming:boolean;onCalculate:()=>void
 draftDirty:boolean;onRestore:()=>Promise<void>;onBack:()=>void;onContinue:()=>Promise<void>
 mode:'comparisons'|'review';designEditor:ReactNode
}
const caseless=(a:string,b:string)=>a.localeCompare(b,undefined,{sensitivity:'base',numeric:true})

export function NormalizationStep(p:NormalizationProps) {
 const [saving,setSaving]=useState(false),[error,setError]=useState('')
 const [advanced,setAdvanced]=useState({run:p.selectedRunId,open:false})
 const advancedOpen=advanced.run===p.selectedRunId&&advanced.open
 const review=p.mode==='review',design=p.design??p.experiment.experiment_design
 const biological=p.sampleOptions.filter(sample=>!p.technicalSamples.includes(sample))
 const prefix=sharedPrefix(biological),short=(sample:string)=>withoutPrefix(sample,prefix)
 const targets=p.assayOptions.filter(assay=>!p.config.referenceAssays.includes(assay))
 const analysed=p.analyseAll?targets:p.config.targetAssay?[p.config.targetAssay]:[]
 const eligible=p.conditions.flatMap(row=>row.rows),exclusions=p.experiment.measurement_exclusions??{}
 const choices=controlChoices(eligible,prefix).map(choice=>({...choice,controls:fillControls(eligible,p.sampleGroups,choice.samples,true)}))
 const selectedChoice=choices.find(choice=>sameControls(choice.controls,p.controls))
 const measured=[...new Set([...analysed,...p.config.referenceAssays])]
 const referenceCoverage=missingMeasurements(eligible,p.assayOptions,p.experiment.measurement_exclusions)
 const gaps=controlGaps(p.conditions,p.controls,p.config.referenceAssays,analysed,exclusions),blocking=gaps.filter(stopsCalculation),open=gaps.filter(gap=>!stopsCalculation(gap))
 const gapList=(shown:ControlGap[])=><ControlGaps gaps={shown} short={short} busy={saving||p.busy} onExclude={gap=>void exclude(gap)}/>
 const compared=p.conditions.filter(row=>!usedBy(p.controls,row).length&&!p.controls[row.condition]?.some(name=>row.samples.includes(name))).length
 const controlSummary=`${compared} condition${compared===1?'':'s'} compared with ${p.conditions.length-compared} control${p.conditions.length-compared===1?'':'s'}`
 const run=p.runs.find(value=>value.id===p.selectedRunId)
 const answer=answerOf(design),answered=isAnswered(p.experiment.experiment_design)&&answerOf(p.experiment.experiment_design)===answer&&!p.openReading
 const annotated=new Map(eligible.map(row=>[row.name,row.metadata]))
 const comparisons=comparedInSetup(p.conditions,p.controls,p.selectedRunId,(_run,sample)=>annotated.get(sample)??{replicate:'',biological_unit_id:''})
 async function exclude(gap:ControlGap){setSaving(true);setError('');try{await p.onExcludeWells(excludeWells(exclusions,gap.wells,NO_CT))}catch(reason){setError(`Nothing was changed: the wells could not be saved.${reason instanceof Error?` ${reason.message}`:''}`)}finally{setSaving(false)}}
 async function next(){setSaving(true);setError('');try{await p.onContinue()}catch(reason){setError(reason instanceof Error?reason.message:'Could not save your setup. Your choices are still here.')}finally{setSaving(false)}}
 const issues=[...(review?p.issues:p.continueIssues)]
 return <section className={`setup-step normalization-step ${review?'setup-review':'setup-comparisons'}`}>
  <div className="setup-section-heading"><div><h3>{review?'Review your analysis':'Choose what to compare'}</h3><p>{review?'Check the comparison groups and reference genes, then calculate a new saved result.':'Choose the reference genes and what each condition is compared with. The control defines 1×.'}</p></div></div>
  {!review&&p.runs.length>1?<label className="setup-run-select">Instrument run<select aria-label="Analysis run" value={p.selectedRunId} onChange={event=>p.onSelectRun(event.target.value)}>{p.runs.map(value=><option key={value.id} value={value.id}>{value.name}</option>)}</select></label>:<p className="setup-run-context"><span>Run</span> {run?.name??'Choose a run'}{p.runs.length>1?' · runs are analysed separately':''}</p>}
  {review?<div className="analysis-review-facts">
   <div><span>Genes to analyse</span><strong>{analysed.join(', ')||'None selected'}</strong></div>
   <div><span>Reference genes</span><strong>{p.config.referenceAssays.join(' + ')||'None selected'}</strong></div>
   <div><span>Comparison controls</span><strong>{selectedChoice?.label??'Chosen per condition'}</strong><small>{controlSummary}</small></div>
   <div><span>Statistics</span><strong>{testOf(answer)}</strong>{answer!=='none'&&!answered&&<small>P-values wait until you confirm the replicates</small>}</div>
  </div>:<>
   <div className="setup-choice-grid">
    <div className="comparison-control-choice"><label>Compare treatments with<select aria-label="Compare treatments with" value={selectedChoice?.key??''} onChange={event=>{setError('');const choice=choices.find(option=>option.key===event.target.value);if(choice)p.onControls(choice.controls)}}><option value="">{Object.keys(p.controls).length?'Chosen per condition':'Choose comparison controls'}</option>{choices.map(choice=><option key={choice.key} value={choice.key}>{choice.label}</option>)}</select></label><p className="setup-hint">Fills in the table below, within the same cell line and concentration where there is one. You can change every row.</p></div>
    <fieldset className="selection-group"><legend>Reference genes <small>{p.config.referenceAssays.length} selected</small></legend><p className="setup-hint">Housekeeping genes used for normalization. Confirm the genes specified in your protocol. A name match suggests a reference; it does not validate its measurements or stability.</p><div className="chip-options">{[...p.assayOptions].sort(caseless).filter(assay=>p.analyseAll||assay!==p.config.targetAssay).map(assay=><label key={assay} className="chip-option"><input type="checkbox" aria-label={`Use ${assay} as reference`} checked={p.config.referenceAssays.includes(assay)} onChange={event=>p.onReference(assay,event.target.checked)}/><span>{assay}{referenceCoverage.some(note=>note.assay===assay)&&<small className="reference-missing">No usable Ct in {referenceCoverage.find(note=>note.assay===assay)?.count}/{eligible.length} samples</small>}</span></label>)}</div></fieldset>
   </div>
  </>}

  <div className="comparison-preview"><div className="setup-subheading"><h4>{review?'Comparisons':'What each condition is compared with'}</h4></div>
   {open.length>0&&<div className="open-gaps">{gapList(open)}</div>}
   <ComparisonTable key={p.selectedRunId} conditions={p.conditions} controls={p.controls} onChange={review?undefined:controls=>{setError('');p.onControls(controls)}} assays={measured} references={p.config.referenceAssays} exclusions={p.experiment.measurement_exclusions} short={short}/>
  </div>

  {!review&&comparisons.length>0&&<section className="replicate-test" aria-label="Replicates and significance test"><h4>Replicates and significance test</h4>
   {p.openReading&&<p className="setup-hint">Read from the plate: {p.openReading}. The wells of each culture are listed in step 1, Check samples.</p>}
   <ReplicateQuestion compared={comparisons} answer={answer} onAnswer={p.onAnswer} short={short} disabled={p.busy||p.confirming}/>
   {answered?<p className="answer-state">Confirmed: {testOf(answer).toLowerCase().replace('welch','Welch').replace('holm','Holm')}.</p>:<div className="question-actions"><button className="quiet-button" disabled={p.busy||p.confirming} onClick={()=>p.onConfirmReplicates(answer)}>This is correct</button><span className="setup-hint">You can also calculate first: fold changes do not depend on this, p-values wait for it.</span></div>}
  </section>}

  {p.exclusionsToCheck.length>0&&<p className="sample-warning"><strong>Check the excluded cultures.</strong> {p.exclusionsToCheck.map(short).join(', ')} {p.exclusionsToCheck.length===1?'was':'were'} excluded in the last calculation, but the wells of {p.exclusionsToCheck.length===1?'that name':'those names'} may have changed since. See Exclude individual cultures{review?' in the previous step':''}, under Advanced settings.{!review&&!advancedOpen&&<> <button className="text-button" onClick={()=>setAdvanced({run:p.selectedRunId,open:true})}>Open Advanced settings</button></>}</p>}

  {review?<div className="review-explanation"><p><strong>{analysed.join(', ')||'The selected genes'}</strong> will be normalized to <strong>{p.config.referenceAssays.join(' + ')||'the selected reference genes'}</strong>. Each condition is divided by its own control in the table above: fold change = 2^−(ΔCt condition − mean ΔCt control), where ΔCt is the target Ct minus the mean reference Ct.</p><p>Treatments with missing required measurements stay incomplete. Missing selected reference measurements in comparison controls block calculation. Saving a new calculation keeps earlier results in History.</p>{Object.keys(p.excludedSamples).length>0&&<p>{Object.keys(p.excludedSamples).length} sample(s) excluded with recorded reasons.</p>}</div>:<>
   <div className="setup-target-choice">{targets.length===1&&p.analyseAll?<p><span>Gene to analyse</span><strong>{targets[0]}</strong></p>:<><label className="inline-check"><input aria-label="Calculate every non-reference gene" type="checkbox" checked={p.analyseAll} onChange={event=>p.onAnalyseAll(event.target.checked)}/>Analyse all non-reference genes ({targets.length})</label>{!p.analyseAll&&<label className="target-select">Target gene<select aria-label="Target gene" value={p.config.targetAssay} onChange={event=>p.onTarget(event.target.value)}><option value="">Select a target</option>{[...p.assayOptions].filter(assay=>!p.config.referenceAssays.includes(assay)).sort(caseless).map(assay=><option key={assay}>{assay}</option>)}</select></label>}</>}</div>
   <details className="setup-advanced" open={advancedOpen} onToggle={event=>setAdvanced({run:p.selectedRunId,open:event.currentTarget.open})}><summary>Advanced settings</summary>
    <div className="setup-columns"><label>Screening fold-change threshold<input type="number" min="0.01" step="0.1" value={p.hitThreshold} onChange={event=>p.onThreshold(Number(event.target.value))}/></label></div>
    {p.designEditor}
    <details className="setup-sample-exclusions"><summary>Exclude individual cultures</summary><p>Enter a reason to exclude a sample from this calculation. Its original measurements are preserved. Sample roles can be corrected in Check samples.</p><div className="results-table-wrap"><table><thead><tr><th>Sample</th><th>Exclusion reason</th></tr></thead><tbody>{biological.map(sample=><tr key={sample}><td title={sample}>{short(sample)}</td><td><input aria-label={`Exclusion reason for ${sample}`} value={p.excludedSamples[sample]??''} placeholder="Blank = include" onChange={event=>p.onExclusion(sample,event.target.value)}/></td></tr>)}</tbody></table></div></details>
    {p.draftDirty&&<button className="text-button" onClick={()=>{setError('');void p.onRestore().catch(reason=>setError(reason instanceof Error?reason.message:'Could not restore the saved setup.'))}}>Restore saved setup</button>}
   </details>
  </>}
  {(issues.length>0||blocking.length>0||error||p.analysisError)&&<div className="setup-summary needs-input" role="alert">{(error||p.analysisError)&&<p>{error||p.analysisError}</p>}{issues.length+blocking.length>0&&<><h4>{review?'Before you calculate':'Before you continue'}</h4>{issues.length>0&&<ul>{issues.map(issue=><li key={issue}>{issue}</li>)}</ul>}{blocking.length>0&&gapList(blocking)}</>}</div>}
  <footer className="setup-footer"><button className="text-button" disabled={saving||p.busy} onClick={p.onBack}>Back</button><div><span>{review?controlSummary:'Step 3 shows a summary. Nothing is calculated before you say so.'}</span>{review?<button className="run-button" disabled={p.busy||p.confirming||issues.length+blocking.length>0} onClick={p.onCalculate}>{p.busy?'Calculating…':'Calculate expression'}</button>:<button disabled={saving||p.confirming||issues.length+blocking.length>0} onClick={()=>void next()}>{saving?'Saving…':'Save and go to step 3'}</button>}</div></footer>
 </section>
}
