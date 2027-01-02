import {analysisStale} from './concentrations'
import {useState,type ReactNode} from 'react'
import type {AnalysisResult,Experiment,QualityChange,RawRecord,SampleMetadata,ExclusionPreview} from './types'
import {usePresentation} from './usePresentation'
import {orderedAssays,reorderAssays,applyPlotOptions,plotKey,seriesColor,effectivePlotOptions,setErrorBars,setSharedY as shareY,type Presentation} from './presentation'
import {FigureAppearance} from './FigureAppearance'
import {resultEvidence} from './resultEvidence'
import {EvidenceSummary} from './EvidenceSummary'
import {DistributionDiagnostics} from './DistributionDiagnostics'
import {PublicationFigure} from './PublicationFigure'
import {QualityPanel} from './QualityPanel'
import {OverviewHeatmap,type Availability} from './OverviewHeatmap'
import {holdsBackTwo,withErrorBars,withTwo} from './errorBars'
import {ErrorBarSelect} from './ErrorBarSelect'
import {automaticYRange,colorGroups,type ColorBy,type ColorGroup,type PlotOptions} from './plotOptions'
import {StatisticsResults} from './StatisticsPanel'
import {mean,analysisGroup,coherentAnalyses,culturesPerPlace,namedAnnotation,observation,seriesLabel,sampleKey,sampleAnnotation,sampleFactors,type Observation} from './plotData'
import {StabilityView} from './StabilityView'
import {defaultStabilityGenes} from './stability'
import {StatusBanner,type CheckEntries} from './StatusBanner'
import type {PlateChecks} from './OverviewChecks'
import {plateCheckEntries} from './plateCheckEntries'
import {CalculationPanel} from './CalculationPanel'
import {DashboardFilters,type FactorGroup} from './DashboardFilters'
import type {SampleRef} from './FigureMarks'
import {defaultCulture} from './calculation'
import {axisControl,chosenControl,controlPairs,figureCategories,sampleControl} from './figureConditions'
import {readingSummary} from './replicateReading'
import {dashboardStatus} from './status'
import {SignificanceSelect} from './SignificanceSelect'
import {MARK_ROOM} from './significance'
import {ANSWERS,answerOf,comparedInResults,isAnswered} from './replicateQuestion'
import {groupQualityFlags} from './qcGroups'
import {FigureReadout,type ReadoutFact} from './FigureReadout'
import {FigureGridHeader} from './FigureGridHeader'
import {CtDotsToggle} from './CtDotsToggle'
import {LEFT_OUT_CROSS,UNNAMED_DOTS,cultureWells,dotMeaning,hasDotChoice} from './ctDots'
import {FIGURE_THEMES,figureTheme} from './figureTheme'
import {baselineNotes,detectionSummary,effectiveBaselines} from './resultNotes'
import {sharedPrefix,withoutPrefix} from './sampleNames'
import {UNASSIGNED} from './sampleNumbering'
import {shownWells} from './shownWells'
import {readSamples} from './suggestedSamples'
import {conditionAxis} from './conditionAxis'

type Props={allGenes?:boolean;plateChecks:PlateChecks;experiment:Experiment;versions:{id:string;created_at:string;result:AnalysisResult}[];currentResult:AnalysisResult|null;referenceAssays:string[];annotations:Record<string,SampleMetadata>;
 onPreview:(run:string,assay:string,exclusions:Record<string,string>)=>Promise<ExclusionPreview>;onQuality:(change:QualityChange)=>Promise<void>;
 onRebuild:()=>Promise<{errors:{run_id?:string;target_assay?:string;reason:string}[];runs_rebuilt:number}>;draftDirty:boolean;onSetup:(run?:string)=>void;onSamples:()=>void;onLayout:()=>void;onStabilityGenes:(genes:string[])=>Promise<void>;snapshot?:AnalysisResult|null;onClearSnapshot:()=>void;onStatistics:(result:AnalysisResult)=>void}
const profile=(r:AnalysisResult)=>r.profile_id??JSON.stringify([r.reference_assays,r.baseline_samples??r.baseline_sample,r.sample_groups,r.excluded_samples,r.excluded_measurements])
export function Dashboard({allGenes=false,plateChecks,experiment,versions,currentResult,referenceAssays,annotations:savedAnnotations,onQuality,onPreview,onRebuild,draftDirty,onSetup,onSamples,onLayout,onStabilityGenes,snapshot,onClearSnapshot,onStatistics}:Props) {
 const {presentation,setPresentation,storageNotice,canUndoPresentation,undoPresentation}=usePresentation(experiment.id)
 const [previousOrder,setPreviousOrder]=useState<string[]|null>(null),[dragging,setDragging]=useState<string|null>(null),[dropTarget,setDropTarget]=useState<string|null>(null),[layoutStatus,setLayoutStatus]=useState(''),[geneSearch,setGeneSearch]=useState(''),[pinnedOnly,setPinnedOnly]=useState(false)
 const [runFilter,setRunFilter]=useState('all'),[seriesFilter,setSeriesFilter]=useState('all'),[timeFilter,setTimeFilter]=useState('all'),[chosenAssays,setChosenAssays]=useState<string[]|null>(null)
 const [confluencies,setConfluencies]=useState<string[]|null>(null),[cellLines,setCellLines]=useState<string[]|null>(null)
 const [geneKind,setGeneKind]=useState<'expression'|'ct'|null>(null),[geneColumns,setGeneColumns]=useState('auto')
 const [appearanceOpen,setAppearanceOpen]=useState(false)
 // The culture whose calculation is shown, and the gene it was opened from.
 const [explained,setExplained]=useState<(SampleRef&{assay:string})|null>(null),[calculationOpen,setCalculationOpen]=useState(false)
 const [overviewKind,setOverviewKind]=useState<'raw'|'expression'|null>(null)
 const [cellContext,setCellContext]=useState('')
 const [conditionFocus,setConditionFocus]=useState<string|null>(null)
 const [focus,setFocus]=useState(currentResult?.target_assay??''),[tab,setTab]=useState(currentResult?'expression':'target'),[mode,setMode]=useState<'overview'|'report'>('overview')
 const [showThreshold,setShowThreshold]=useState(false),[showExcluded,setShowExcluded]=useState(true)
 const [preset,setPreset]=useState<'single'|'double'>('double'),[reportKinds,setReportKinds]=useState(['expression']),[rebuilding,setRebuilding]=useState(false),[rebuildStatus,setRebuildStatus]=useState(''),[rebuildErrors,setRebuildErrors]=useState<{run_id?:string;target_assay?:string;reason:string}[]>([])
 // The first calculation of an experiment opens on its fold changes; later ones keep the chosen tab.
 const [hadResult,setHadResult]=useState(Boolean(currentResult))
 if(currentResult&&!hadResult){setHadResult(true);setTab('expression')}
 const runs=experiment.parsed_summary?.runs??[],revision=experiment.context_revision??0
 // A reference-gene stability experiment compares raw Ct of candidate genes; it has no fold changes to show.
 const stability=experiment.analysis_type?.type==='reference_stability'
 // Its figures need to know which wells hold one sample: a clear pattern on the plate is used at once, and said so; nothing is saved.
 const {records,annotations,used:reading}=readSamples(experiment.raw_records??[],savedAnnotations,stability?(experiment.layout_suggestions??[]).filter(suggestion=>suggestion.confident):[])
 const assays=orderedAssays([...new Set(records.map(r=>r.assay))].sort(),presentation.order),selectedAssays=(chosenAssays??assays).filter(a=>assays.includes(a))
 const allResults=[...(currentResult?[currentResult]:[]),...versions.map(v=>v.result)].filter(r=>Array.isArray(r.samples)).sort((a,b)=>(b.created_at??'').localeCompare(a.created_at??''))
 const candidates=snapshot?[snapshot]:coherentAnalyses(allResults)
 const runSettings=new Map<string,AnalysisResult>();for(const r of candidates)if(!runSettings.has(r.run_id))runSettings.set(r.run_id,r)
 const metadata=(r:Pick<RawRecord,'run_id'|'sample'>)=>namedAnnotation(annotations,r.run_id,r.sample)
 const isTechnical=(r:RawRecord)=>metadata(r).role==='technical_control'
 const selectedRuns=runs.filter(r=>runFilter==='all'||r.id===runFilter)
 const inRun=(r:RawRecord)=>runFilter==='all'||r.run_id===runFilter
 const biological=shownWells(records,isTechnical),runBiological=biological.filter(inRun)
 const factorValue=(m:SampleMetadata,key:'cell_line'|'confluency')=>sampleFactors(m)[key].trim()||'Not annotated'
 const confluencyOptions=[...new Set(biological.map(r=>factorValue(metadata(r),'confluency')))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
 const cellLineOptions=[...new Set(biological.map(r=>factorValue(metadata(r),'cell_line')))].sort()
 const factorMatches=(m:SampleMetadata)=>(confluencies===null||confluencies.includes(factorValue(m,'confluency')))&&(cellLines===null||cellLines.includes(factorValue(m,'cell_line')))
 const allSeries=[...new Set(biological.map(r=>metadata(r).series))].sort(),availableSeries=new Set(runBiological.map(r=>metadata(r).series))
 const effectiveSeries=seriesFilter==='all'||availableSeries.has(seriesFilter)?seriesFilter:'all'
 const seriesRecords=runBiological.filter(r=>(effectiveSeries==='all'||metadata(r).series===effectiveSeries)&&factorMatches(metadata(r)))
 const times=[...new Map(seriesRecords.filter(r=>metadata(r).timepoint!=null).map(r=>{const m=metadata(r);return [`${m.time_unit}:${m.timepoint}`,m] as const})).entries()].sort((a,b)=>a[1].time_unit.localeCompare(b[1].time_unit)||a[1].timepoint!-b[1].timepoint!)
 const effectiveTime=times.some(([key])=>key===timeFilter)?timeFilter:'all'
 const matches=(run:string,m:SampleMetadata)=>(runFilter==='all'||run===runFilter)&&(effectiveSeries==='all'||m.series===effectiveSeries)&&(effectiveTime==='all'||`${m.time_unit}:${m.timepoint}`===effectiveTime)&&(conditionFocus==null||m.condition===conditionFocus)&&factorMatches(m)
 const scope=seriesRecords.filter(r=>matches(r.run_id,metadata(r))),visible=scope.filter(r=>selectedAssays.includes(r.assay))
 const savedRefs=[...new Set(selectedRuns.flatMap(r=>runSettings.get(r.id)?.reference_assays??referenceAssays))]
 const referencesFor=(run:string)=>runSettings.get(run)?.reference_assays??referenceAssays
 const onlyReference=(assay:string)=>selectedRuns.length>0&&selectedRuns.every(r=>referencesFor(r.id).includes(assay))
 const targets=selectedAssays.filter(a=>!onlyReference(a)),housekeeping=savedRefs.filter(a=>assays.includes(a))
 const mixedRoles=selectedAssays.filter(a=>savedRefs.includes(a)&&!onlyReference(a))
 const effectiveAssay=selectedAssays.includes(focus)?focus:selectedAssays.find(a=>!onlyReference(a))??selectedAssays[0]??''
 const displayLabel=(label:string)=>runs.reduce((value,run,index)=>/^[a-f0-9]{8}-[a-f0-9-]{27}$/i.test(run.name)?value.replaceAll(run.name,`Run ${index+1}`):value,label)
 const colorDomain=[...new Set(biological.map(r=>observation(r.sample,r.run_id,r.run_name,metadata(r),[],'').seriesLabel))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
 // An unconfirmed origin is disclosed in figure notes, not in the axis title of exported figures.
 const timeAxisLabel=experiment.experiment_design?.time_origin?.trim()?`Time from ${experiment.experiment_design.time_origin}`:'Time'
 const stale=(r:AnalysisResult)=>analysisStale(r,revision)
 const staleCount=candidates.filter(stale).length
 const failures=new Map<string,string>()
 for(const r of allResults){if(runSettings.get(r.run_id)&&profile(runSettings.get(r.run_id)!)!==profile(r))continue;for(const error of r.batch_errors??[])if(!failures.has(`${r.run_id}:${error.target_assay}`))failures.set(`${r.run_id}:${error.target_assay}`,error.reason)}
 const availability:Availability[]=selectedRuns.flatMap(run=>targets.map(assay=>{const result=candidates.find(r=>r.run_id===run.id&&r.target_assay===assay);return {run:run.id,assay,result,reference:referencesFor(run.id).includes(assay),reason:referencesFor(run.id).includes(assay)?'Reference gene in this run.':result?'':failures.get(`${run.id}:${assay}`)??'Not calculated with the selected analysis settings. Set up or recalculate this run.',stale:!!result&&stale(result)}}))
 const qcFlags=(experiment.quality?.flags??[]).filter(f=>runFilter==='all'||f.run_id===runFilter),unresolved=qcFlags.filter(f=>f.status==='needs_review').length
 const openSplits=plateChecks.splits.filter(split=>!split.confirmed)
 // Fold changes rest on the wells and on how they were read; what replicates share only decides the p-values.
 const provisional=openSplits.length>0||unresolved>0
 const runName=(id:string)=>runs.find(r=>r.id===id)?.name??id
 const shortRun=(id:string)=>runName(id).match(/_(\d+)$/)?.[1]?`Run ${runName(id).match(/_(\d+)$/)![1]}`:runName(id)
 const activeAnalyses=candidates.filter(r=>(runFilter==='all'||r.run_id===runFilter)&&r.target_assay===effectiveAssay)
 const runAnalyses=candidates.filter(r=>runFilter==='all'||r.run_id===runFilter)
 const openSetup=()=>onSetup(runFilter==='all'?undefined:runFilter)
 const refForFocus=[...new Set(activeAnalyses.flatMap(r=>r.reference_assays))];if(!refForFocus.length)refForFocus.push(...housekeeping)
 const filterContext={cell_lines:cellLines??'all',confluencies:confluencies??'all',run:runFilter,series:effectiveSeries,time:effectiveTime,assays:selectedAssays}
 const seriesRuns=new Map<string,Set<string>>();for(const r of biological){const s=metadata(r).series;if(!seriesRuns.has(s))seriesRuns.set(s,new Set());seriesRuns.get(s)!.add(r.run_id)}
 const confounded=seriesRuns.size>1&&[...seriesRuns.values()].every(set=>set.size===1)&&new Set([...seriesRuns.values()].flatMap(set=>[...set])).size>1
 function inspect(assay:string,next='expression'){if(next==='quality'&&!selectedAssays.length)setChosenAssays(null);setFocus(assay||assays[0]);setTab(onlyReference(assay)&&next==='expression'?'reference':next);setMode('overview');requestAnimationFrame(()=>document.getElementById('assay-inspector')?.scrollIntoView({behavior:'smooth',block:'start'}))}
 async function rebuild(){setRebuilding(true);try{const result=await onRebuild();setRebuildErrors(result.errors);setRebuildStatus(`Recalculated ${result.runs_rebuilt} run(s).${result.errors.length?` ${result.errors.length} gene(s) without a result.`:''}`)}catch(e){setRebuildStatus(e instanceof Error?e.message:'Could not recalculate.')}finally{setRebuilding(false)}}
 function rawPoints(assay:string,technical=false){
  // QC never inherits a biological time or condition filter.
  const data=(technical?records.filter(r=>inRun(r)&&isTechnical(r)):scope).filter(r=>r.assay===assay)
  const groups=new Map<string,RawRecord[]>();for(const row of data){const key=sampleKey(row.run_id,row.sample);groups.set(key,[...(groups.get(key)??[]),row])}
  const points:Observation[]=[...groups.values()].map(rows=>{
   const first=rows[0],sampleExcluded=runSettings.get(first.run_id)?.excluded_samples?.includes(first.sample)??false
   const included=(r:RawRecord)=>!r.omit&&!experiment.measurement_exclusions?.[r.measurement_id!]&&!sampleExcluded&&r.ct!=null&&Number.isFinite(r.ct)&&r.status==='detected'
   const point=observation(first.sample,first.run_id,first.run_name,metadata(first),rows.filter(included).map(r=>r.ct!),`${first.run_name}; ${first.sheet}; wells ${rows.map(r=>r.well).join(', ')}`)
   point.wells=rows.filter(included).map(r=>r.well)
   const compared=runSettings.get(first.run_id);if(compared&&!technical)point.control=chosenControl(compared,first.sample)
   if(showExcluded){const removed=rows.filter(r=>r.ct!=null&&(r.omit||experiment.measurement_exclusions?.[r.measurement_id!]||sampleExcluded));point.omitted=removed.map(r=>r.ct!);point.omittedDetails=removed.map(r=>({well:r.well,reason:r.omit?'Instrument omitted':experiment.measurement_exclusions?.[r.measurement_id!]??'Sample excluded in saved analysis'}))}
   const cultureMean=technical||first.sample===UNASSIGNED?null:mean(point.values)
   point.data=rows.map(r=>({run:r.run_name,sample_instance_id:sampleKey(r.run_id,r.sample),sample:r.sample,well:r.well,assay:r.assay,ct:r.ct,status:r.status,instrument_omitted:r.omit,exclusion_reason:experiment.measurement_exclusions?.[r.measurement_id!]??(sampleExcluded?'Sample excluded in saved analysis':''),used_in_mean:included(r),culture_mean_ct:cultureMean,plotted:included(r)||(showExcluded&&r.ct!=null&&(r.omit||!!experiment.measurement_exclusions?.[r.measurement_id!]||sampleExcluded)),cell_line:sampleFactors(metadata(r)).cell_line,confluency:sampleFactors(metadata(r)).confluency,condition:metadata(r).condition,series:metadata(r).series,time:metadata(r).timepoint,time_unit:metadata(r).time_unit,biological_replicate:metadata(r).replicate,biological_unit_id:metadata(r).biological_unit_id??'',source_sheet:r.sheet,source_row:r.row_number,measurement_id:r.measurement_id}))
   return first.sample===UNASSIGNED?{...point,unnamed:true,categoryLabel:'No sample name'}:point
  })
  return {points,data}
 }
 function saveOptions(kind:'ct'|'expression',assay:string,technical:boolean,options:PlotOptions,scope:'plot'|'axes'|'style'){
  setPresentation(current=>applyPlotOptions(current,plotKey(kind,assay,technical),kind,options,scope))
  setLayoutStatus(scope==='plot'?`${assay} figure settings saved.`:scope==='axes'?`Dashboard ${kind==='ct'?'Ct':'expression'} axes updated; individual axis overrides cleared.`:'Dashboard style updated; individual style overrides cleared.')
 }
 function inheritOptions(kind:'ct'|'expression',assay:string,technical=false){setPresentation(current=>{const overrides={...current.plotOverrides};delete overrides[plotKey(kind,assay,technical)];return {...current,plotOverrides:overrides}})}
 const panelMode=allGenes||mode==='report'
 const measured=assays.filter(assay=>assay!=='Unassigned assay'&&biological.some(r=>r.assay===assay&&r.sample!==UNASSIGNED&&r.ct!=null&&r.status==='detected'))
 // Measured, but only in wells without a sample name: there is raw data to show and nothing to compare yet.
 const unnamedGenes=measured.length?[]:assays.filter(assay=>assay!=='Unassigned assay'&&biological.some(r=>r.assay===assay&&r.ct!=null))
 const stabilityGenes=experiment.analysis_type?.stability_genes??defaultStabilityGenes(measured)
 const usableWell=(r:RawRecord)=>!r.omit&&!experiment.measurement_exclusions?.[r.measurement_id!]&&r.status==='detected'&&r.ct!=null&&Number.isFinite(r.ct)
 const showAllErrorBars=()=>setPresentation(current=>setErrorBars(current,withTwo))
 function rawFigure(assay:string,technical=false,toolbar?:ReactNode){
  const {points,data}=rawPoints(assay,technical),controlWells=data.length?0:records.filter(r=>r.assay===assay&&inRun(r)&&isTechnical(r)).length
  const sourceIds=new Set(data.map(r=>r.measurement_id))
  const scopedExclusions=Object.fromEntries(Object.entries(experiment.measurement_exclusions??{}).filter(([id])=>sourceIds.has(id)))
  const scopedQuality={unresolved_in_experiment:experiment.quality?.unresolved_count,spread_threshold:experiment.quality?.spread_threshold,
    flags:(experiment.quality?.flags??[]).filter(f=>f.assay===assay&&data.some(r=>r.run_id===f.run_id&&r.sample===f.sample)).map(f=>({id:f.id,run_id:f.run_id,sample:f.sample,assay:f.assay,message:f.message,status:f.status,review:f.review}))}
  return <PublicationFigure key={`${technical?'qc':'ct'}:${assay}`} title={assay} subtitle={technical?'Technical control · raw Ct · QC only':stability?'Raw Ct per condition':savedRefs.includes(assay)?'Reference gene · raw Ct':'Target gene · raw Ct'} observations={points} kind="ct" technical={technical} colorDomain={colorDomain} labelFor={displayLabel} timeAxisLabel={timeAxisLabel} emptyMessage={controlWells?`${assay} was only measured in ${controlWells} control well${controlWells===1?'':'s'} (${[...new Set(records.filter(r=>r.assay===assay&&inRun(r)).map(r=>r.sample))].join(', ')}), which are not shown here.`:undefined} preset={allGenes?'single':preset} compactDisplay={panelMode} panelNotes={mode==='report'?'always':'print'} toolbar={toolbar} onShowErrorBars={showAllErrorBars} presentation={presentation} sharedRange={sharedRanges.ct} colorDomains={colorDomains} onOptionsChange={(options,scope)=>saveOptions('ct',assay,technical,options,scope)} onInherit={()=>inheritOptions('ct',assay,technical)} reviewNote={provisional?'Provisional: QC findings or the replicates still need a check':'QC findings reviewed'} methods={{filters:technical?{run:runFilter,assay,qc:'Condition and time filters not applied'}:filterContext,design:experiment.experiment_design,context_revision:revision,exclusions:scopedExclusions,qc:scopedQuality}}
   missing={data.filter(r=>r.ct==null||r.status!=='detected').length} omitted={data.filter(r=>r.omit||experiment.measurement_exclusions?.[r.measurement_id!]).length}/>
 }
 function normalizedPoints(assay:string){
  const analyses=candidates.filter(r=>r.target_assay===assay&&(runFilter==='all'||r.run_id===runFilter)),entries=availability.filter(a=>a.assay===assay)
  const points=analyses.flatMap(result=>result.samples.flatMap(row=>{const m=namedAnnotation(result.sample_instances??result.sample_metadata,result.run_id,row.sample);if(row.fold_change==null||!result.sample_groups?.[row.sample]||!matches(result.run_id,{...m,cell_line:sampleFactors(sampleAnnotation(annotations,result.run_id,row.sample)).cell_line,confluency:sampleFactors(sampleAnnotation(annotations,result.run_id,row.sample)).confluency}))return[]
   const point=observation(row.sample,result.run_id,runName(result.run_id),m,[row.fold_change],`control ${(row.baseline_samples??effectiveBaselines(result)).join(', ')}; reference genes ${result.reference_assays.join(', ')}`)
   point.control=sampleControl(result,row.sample)
   point.data=[{run:runName(result.run_id),sample_instance_id:sampleKey(result.run_id,row.sample),sample:row.sample,assay,...sampleFactors(sampleAnnotation(annotations,result.run_id,row.sample)),condition:m.condition,series:m.series,time:m.timepoint,time_unit:m.time_unit,biological_unit_id:m.biological_unit_id??'',target_ct_values:row.target_ct_values,target_wells_detected:row.target_wells?.detected,target_wells_total:row.target_wells?.total,reference_ct_values:row.reference_ct_values,target_ct_mean:row.target_ct_mean,reference_ct_mean:row.reference_ct_mean,delta_ct:row.delta_ct,delta_delta_ct:row.delta_delta_ct,fold_change:row.fold_change,statistics_method:result.statistics?.method,holm_adjusted_p:result.statistics?.comparisons.find(c=>c.condition===result.sample_groups?.[row.sample])?.adjusted_p_value,comparison_status:result.statistics?.comparisons.find(c=>c.condition===result.sample_groups?.[row.sample])?.status,comparison_family:result.statistics?.family,concentration_nm:row.concentration_nm,baseline_samples:row.baseline_samples??effectiveBaselines(result),baseline_note:result.baseline_note??'',references:result.reference_assays,analysis_id:result.analysis_id,analysis_revision:result.context_revision,current_revision:revision,stale:stale(result)}];return[point]}))
  return {analyses,entries,points}
 }
 // A report is for paper: it has no calculation panel, so its dots do not open one.
 const canExplain=allGenes||mode!=='report'
 const samplePrefix=sharedPrefix(biological.map(r=>r.sample))
 function normalizedFigure(assay:string,toolbar?:ReactNode){
  const {analyses,entries,points}=normalizedPoints(assay)
  const evidence=analyses.flatMap(result=>resultEvidence(result,points,revision))
  const refs=[...new Set(analyses.map(r=>r.reference_assays.join(' + ')))]
  const missing=entries.filter(e=>!e.result&&!e.reference)
  const note=analyses.some(stale)?'STALE saved result · recalculate':provisional?'Provisional: QC findings or the replicates still need a check':'Saved result; QC findings reviewed'
  const threshold=[...new Set(analyses.map(r=>r.hit_threshold??1.5))]
  // Only exceptions are badged: unavailable runs, reference roles, and out-of-date runs when others are current.
 const mixedStale=entries.some(e=>e.result&&e.stale)&&entries.some(e=>e.result&&!e.stale)
 const badges=entries.filter(e=>e.reference||!e.result||(mixedStale&&e.stale))
 const coverage=badges.length?<div className="coverage-badges" aria-label={`${assay} run coverage`}>{badges.map(e=><span key={e.run} className={e.reference?'reference-badge':!e.result?'unavailable-badge':'stale-badge'} title={e.reason}>{shortRun(e.run)}: {e.reference?'reference gene':!e.result?'unavailable':'out of date'}</span>)}</div>:undefined
 return <div className="normalized-wrapper" key={assay}>
   <PublicationFigure title={assay} status={coverage} toolbar={toolbar} selected={canExplain&&explained?.assay===assay?explained:null} onSelectSample={canExplain?(run,sample)=>explain(assay,run,sample):undefined} subtitle={analyses.length?`Reference genes: ${refs.join(' / ')} · control: ${controlTitleOf(points)}`:'No fold change available'} observations={points} kind="expression" references={[...new Set(analyses.flatMap(r=>r.reference_assays))]} bars={presentation.bars} onShowErrorBars={showAllErrorBars} threshold={showThreshold&&threshold.length===1?threshold[0]:undefined} colorDomain={colorDomain} labelFor={displayLabel} timeAxisLabel={analyses[0]?.experiment_design?.time_origin?`Time from ${analyses[0].experiment_design.time_origin}`:'Time'} preset={allGenes?'single':preset} compactDisplay={panelMode} panelNotes={mode==='report'?'always':'print'} presentation={presentation} evidence={evidence} sharedRange={sharedRanges.expression} sharedLogRange={sharedRanges.expressionLog} colorDomains={colorDomains} onOptionsChange={(options,scope)=>saveOptions('expression',assay,false,options,scope)} onInherit={()=>inheritOptions('expression',assay)} reviewNote={note} methods={{filters:filterContext,current_quality:{unresolved_count:experiment.quality?.unresolved_count,reviewed_count:experiment.quality?.reviewed_count,spread_threshold:experiment.quality?.spread_threshold},analyses:analyses.map(r=>({id:r.analysis_id,settings:r.analysis_settings,revision:r.context_revision,stale:stale(r),statistics:r.statistics,design:r.experiment_design,qc:r.qc_summary,baseline_used:effectiveBaselines(r),baseline_note:r.baseline_note,detection_notes:r.detection_notes})),coverage:entries.map(e=>({run:e.run,state:e.result?e.stale?'stale':'available':'unavailable',reason:e.reason}))}} emptyMessage={missing.map(e=>`${shortRun(e.run)}: ${e.reason}`).join(' ')||'No complete cultures match these filters.'}
    footer={allGenes?undefined:<>{baselineNotes(analyses).map(note=><p key={note} className="figure-coverage-note">{note}</p>)}<EvidenceSummary evidence={evidence}/>{showThreshold&&threshold.length>1&&<p className="figure-coverage-note">Saved effect thresholds differ between runs. Select one run to show its threshold line.</p>}{analyses.length>0&&mode==='report'&&<div className="figure-analysis-links"><button className="quiet-button" onClick={()=>onStatistics(analyses[0])}>Statistics &amp; assumptions</button></div>}{!panelMode&&missing.length>0&&points.length>0&&<p className="figure-coverage-note">{missing.map(e=>`${shortRun(e.run)} unavailable: ${e.reason}`).join(' ')}</p>}</>}/>
  </div>
 }
 const expressionPoints=targets.flatMap(assay=>normalizedPoints(assay).points)
 // A shown threshold line belongs inside the shared expression range, like it does in automatic ranges.
 const shownThresholds=showThreshold?[...new Set(candidates.map(r=>r.hit_threshold??1.5))]:[]
 const ctPoints=selectedAssays.flatMap(assay=>rawPoints(assay).points),ctWells=cultureWells(ctPoints)
 const sharedRanges={ct:automaticYRange([...ctPoints,...selectedAssays.flatMap(assay=>rawPoints(assay,true).points)],'ct','linear',[],presentation.plotDefaults.ct.style),expression:automaticYRange(expressionPoints,'expression','linear',shownThresholds,presentation.plotDefaults.expression.style),expressionLog:automaticYRange(expressionPoints,'expression','log2',shownThresholds,presentation.plotDefaults.expression.style,presentation.significance==='none'?0:MARK_ROOM)}
 const colorSources=biological.map(record=>{const m=metadata(record),point=observation(record.sample,record.run_id,record.run_name,m,[],'');point.data=[{...sampleFactors(m),series:m.series,run:record.run_name}];return point})
 const colorDomains=Object.fromEntries((['series','condition','confluency','cell_line','run','sample'] as ColorBy[]).map(by=>[by,colorGroups(colorSources,by)])) as Record<ColorBy,ColorGroup[]>
 const geneView=geneKind??(candidates.length?'expression':'ct')
 const hasResult=(assay:string)=>availability.some(a=>a.assay===assay&&a.result)
 const searchedAssays=(geneView==='expression'?targets:selectedAssays).filter(assay=>assay.toLowerCase().includes(geneSearch.toLowerCase())&&(!pinnedOnly||presentation.favorites.includes(assay)))
 const panelAssays=geneView==='expression'?searchedAssays.filter(hasResult):searchedAssays
 const missingAssays=geneView==='expression'?searchedAssays.filter(assay=>!hasResult(assay)):[]
 const rawOverview=(overviewKind??(candidates.length?'expression':'raw'))==='raw'
 // Matches the figures: a dashboard-wide custom series color wins over the palette.
 const seriesColorOf=(label:string,kind:'ct'|'expression'='expression')=>presentation.plotDefaults[kind].style.groups[label]?.outline??seriesColor(label,Math.max(0,colorDomain.indexOf(label)),presentation)
 // The names of the conditions together, so that what they share is said once above the figures.
 const namingOf=(points:Observation[])=>conditionAxis(points.some(point=>point.time!=null||point.unnamed)?[]:figureCategories(points))
 const controlsOf=(points:Observation[])=>{const naming=namingOf(points);return naming.brackets.length&&naming.controlName?[`${naming.controlName}, each within its own group`]:controlPairs(points)}
 const controlTitleOf=(points:Observation[])=>namingOf(points).controlName??axisControl(points)
 const gridSeries=[...new Set(scope.map(r=>observation(r.sample,r.run_id,r.run_name,metadata(r),[],'').seriesLabel))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
 function gridHeader(kind:'ct'|'expression',children?:ReactNode){
  const unnamed=kind==='ct'&&scope.length>0&&scope.every(r=>r.sample===UNASSIGNED),crossed=kind==='ct'&&ctPoints.some(point=>point.omitted?.length)
  const meaning=`${unnamed?UNNAMED_DOTS:dotMeaning(kind,presentation.ctDots,ctWells)}${crossed?`; ${LEFT_OUT_CROSS}`:''}`
  return <FigureGridHeader meaning={meaning} dots={unnamed?'wells':kind==='ct'?presentation.ctDots:'cultures'} series={gridSeries} colorOf={label=>presentation.plotDefaults[kind].style.colorBy==='series'?seriesColorOf(label,kind):null} labelFor={displayLabel} kind={kind} scale={kind==='expression'?presentation.plotDefaults.expression.axes.yScale:'linear'} bars={kind==='expression'&&presentation.bars} significance={kind==='expression'&&runAnalyses.some(result=>result.statistics?.comparisons.some(comparison=>comparison.status==='tested'))?presentation.significance:'none'} control={controlTitleOf(expressionPoints)} shared={displayLabel(namingOf(kind==='expression'?expressionPoints:ctPoints).shared)} errorBars={presentation.plotDefaults[kind].style} unnamed={unnamed} pairs={controlsOf(expressionPoints)} timed={times.length>0} timeUnit={times.length&&new Set(times.map(([,m])=>m.time_unit)).size===1?times[0][1].time_unit:undefined}>{children}</FigureGridHeader>
 }
 const missingNote=(assays:string[])=>assays.length>0&&<div className="unavailable-genes"><p>No expression result</p><ul>{assays.map(assay=><li key={assay}><strong>{assay}</strong> {availability.filter(a=>a.assay===assay&&!a.result&&!a.reference).map(a=>`${shortRun(a.run)}: ${a.reason}`).join(' ')}</li>)}</ul></div>
 const sharedKind=geneView==='expression'?'expression' as const:'ct' as const
 const setSharedY=(sharedY:boolean)=>{setPresentation(current=>shareY(current,sharedKind,sharedY));setLayoutStatus(sharedY?'All panels now share one y-axis range; per-plot axis settings are kept.':'Each panel uses its own y-axis range again.')}
 function readout(kind:'ct'|'expression',assay:string){
  const points=kind==='expression'?normalizedPoints(assay).points:rawPoints(assay).points
  const {axes,style}=effectivePlotOptions(presentation,plotKey(kind,assay,false),kind),scale=kind==='expression'?axes.yScale:'linear'
  const analyses=candidates.filter(r=>r.target_assay===assay&&(runFilter==='all'||r.run_id===runFilter))
  const openQc=groupQualityFlags(qcFlags.filter(f=>f.assay===assay)).filter(g=>g.unresolved>0).length
  const notes=baselineNotes(analyses),detection=kind==='expression'?detectionSummary(analyses,sample=>withoutPrefix(sample,samplePrefix)):null
  const pairs=controlsOf(points)
  const controls=<>{pairs.length?pairs.map(pair=><span key={pair} className="readout-pair">{pair}</span>):points.length?axisControl(points):'—'}{notes.map(note=><small key={note} className="readout-note">{note}</small>)}</>
  const facts:ReadoutFact[]=kind==='expression'?[{label:'Reference genes',value:[...new Set(analyses.flatMap(r=>r.reference_assays))].join(' + ')||'—'},{label:'Control',value:controls},
   ...(detection?[{label:'Wells',value:<details className="readout-detection"><summary>{detection.text}</summary><p>{detection.detail}. Their means use the detected wells only.</p></details>}]:[]),
   {label:'Results',value:!analyses.length?'Not calculated':analyses.some(stale)?'Out of date':provisional?'Provisional':'Current'}]:[{label:'Role',value:savedRefs.includes(assay)?'Reference gene':'Target gene'}]
  const quality={label:'Quality',value:openQc?<button className="text-button" onClick={()=>setTab('quality')}>{openQc} QC finding{openQc===1?'':'s'} to review</button>:'No open QC findings'}
  return <FigureReadout observations={points} kind={kind} scale={scale} spreadKind={style.spread} colorOf={label=>seriesColorOf(label,kind)} labelFor={displayLabel} facts={[...facts,quality]}/>
 }
 function reorder(from:string,to:string) {
  if(from===to||!assays.includes(from)||!assays.includes(to))return
  setPreviousOrder(assays);setPresentation(current=>({...current,order:reorderAssays(assays,from,to)}));setLayoutStatus(`Moved ${from} to the position of ${to}.`)
 }
 function movePanel(assay:string,direction:number){const index=panelAssays.indexOf(assay),target=panelAssays[index+direction];if(target)reorder(assay,target)}
 function genePanel(assay:string,index:number) {
  const pinned=presentation.favorites.includes(assay),first=geneView==='expression'?defaultCulture(normalizedPoints(assay).analyses):null,explaining=explained?.assay===assay
  const toolbar=<div className="gene-panel-toolbar" role="group" aria-label={`${assay} plot controls`}><button className="plot-drag-handle figure-action" draggable title="Drag to reorder" aria-label={`Drag ${assay} plot; use left and right arrow keys to reorder`} onDragStart={event=>{setDragging(assay);event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',assay)}} onDragEnd={()=>{setDragging(null);setDropTarget(null)}} onKeyDown={event=>{if(event.key==='ArrowLeft'||event.key==='ArrowUp'){event.preventDefault();movePanel(assay,-1)}else if(event.key==='ArrowRight'||event.key==='ArrowDown'){event.preventDefault();movePanel(assay,1)}}}>⠿</button><button className="figure-action pin-toggle" title={pinned?'Pinned':'Pin'} aria-label={`Pin ${assay}`} aria-pressed={pinned} onClick={()=>setPresentation(current=>({...current,favorites:current.favorites.includes(assay)?current.favorites.filter(a=>a!==assay):[...current.favorites,assay]}))}>{pinned?'★':'☆'}</button><button className="figure-action" title="Move earlier" aria-label={`Move ${assay} earlier`} disabled={index===0} onClick={()=>movePanel(assay,-1)}>←</button><button className="figure-action" title="Move later" aria-label={`Move ${assay} later`} disabled={index===panelAssays.length-1} onClick={()=>movePanel(assay,1)}>→</button>{first&&<button className="figure-action" title="How was this calculated?" aria-label={`How was ${assay} calculated?`} aria-expanded={explaining} onClick={()=>explaining?setExplained(null):explain(assay,first.run,first.sample)}>ΔΔCt</button>}</div>
  return <div className="gene-panel" data-assay={assay} data-pinned={pinned} data-drop-target={dropTarget===assay} data-dragging={dragging===assay} key={assay} onDragOver={event=>{if(dragging){event.preventDefault();event.dataTransfer.dropEffect='move';setDropTarget(assay)}}} onDrop={event=>{event.preventDefault();if(dragging)reorder(dragging,assay);setDragging(null);setDropTarget(null)}}>
   {geneView==='expression'?normalizedFigure(assay,toolbar):rawFigure(assay,false,toolbar)}
  </div>
 }
 function explain(assay:string,run:string,sample:string){setExplained({assay,run,sample});setCalculationOpen(true)}
 function calculation(assay:string){
  const {analyses,points}=normalizedPoints(assay),plotted=new Set(points.map(point=>sampleKey(point.run,point.sample)))
  const {axes,style}=effectivePlotOptions(presentation,plotKey('expression',assay,false),'expression')
  return <CalculationPanel analyses={analyses} shown={(run,sample)=>plotted.has(sampleKey(run,sample))} selected={explained?.assay===assay?explained:null} onSelect={(run,sample)=>explain(assay,run,sample)} records={records} exclusions={experiment.measurement_exclusions??{}}
   scale={axes.yScale} spreadKind={style.spread} short={sample=>withoutPrefix(sample,samplePrefix)} runLabel={shortRun} stale={stale}/>
 }
 const calculationCard=(assay:string)=><section className="calculation calculation-card" key={`calculation:${assay}`} aria-label={`Calculation of ${assay}`}><header><h4>How was <span className="gene-symbol">{assay}</span> calculated?</h4><button className="icon-button" aria-label="Close calculation" onClick={()=>setExplained(null)}>×</button></header>{calculation(assay)}</section>
 const compared=comparedInResults(candidates,(run,sample)=>sampleAnnotation(annotations,run,sample)),design=experiment.experiment_design
 const waiting=!snapshot&&candidates.some(result=>result.statistics?.waiting&&result.statistics.comparisons.length>0)
 const question=waiting&&compared.length>0&&(openSplits.length>0||!isAnswered(design))?{compared,answer:answerOf(design),short:(sample:string)=>withoutPrefix(sample,samplePrefix)}:undefined
 const qcGroups=groupQualityFlags(qcFlags)
 const misreadNumbers=candidates.some(result=>result.requires_dose_review||result.requires_time_review)
 const status=dashboardStatus({staleCount,misreadNumbers,resultCount:candidates.length,qcFindings:qcGroups.filter(group=>group.unresolved>0).length,nameChecks:Object.keys(experiment.name_checks??{}).length,...(waiting?{pValues:question?'question' as const:'recalculate' as const}:{}),draftDirty,confounded,mixedRoles,replicates:openSplits.length?readingSummary(openSplits):undefined,sharedNames:plateChecks.suggestions.length,numbered:plateChecks.layouts.length>0,layout:{blocking:(experiment.layout_checks??[]).filter(check=>check.blocking).length,unnamedWells:(experiment.layout_checks??[]).filter(check=>check.kind==='unnamed_wells').reduce((n,check)=>n+check.wells.length,0),read:reading.length>0}})
 const checkEntries:CheckEntries={...plateCheckEntries(plateChecks,question),
  layout:{actions:[{label:'Set up plate layout',onClick:onLayout}]},
  // A dose or time that an earlier version may have misread is checked first: calculating waits for it.
  stale:{actions:[misreadNumbers&&Object.keys(experiment.name_checks??{}).length>0?{label:'Check sample names',onClick:onSamples}:{label:rebuilding?'Recalculating…':'Recalculate results',onClick:()=>void rebuild(),disabled:rebuilding||!allResults.length}]},
  qc:{actions:[{label:'Review QC',onClick:()=>inspect(effectiveAssay,'quality')}]},names:{actions:[{label:'Check sample names',onClick:onSamples}]},test:{actions:[{label:rebuilding?'Calculating…':'Calculate again',onClick:()=>void rebuild(),disabled:rebuilding}]},draft:{actions:[{label:'Open setup',onClick:openSetup}]},
 }
 const reviewedGroups=qcGroups.filter(group=>group.unresolved===0).length
 const statusNote=reviewedGroups?`${reviewedGroups} QC finding${reviewedGroups===1?'':'s'} reviewed`:undefined
 const resetFilters=()=>{setRunFilter('all');setSeriesFilter('all');setTimeFilter('all');setChosenAssays(null);setCellContext('');setConditionFocus(null);setCellLines(null);setConfluencies(null)}
 const clearFocus=()=>{setConditionFocus(null);setCellContext('')}
 const factorGroups:FactorGroup[]=[{label:'Cell line',options:cellLineOptions,value:cellLines,set:setCellLines},{label:'Confluency',options:confluencyOptions,value:confluencies,set:setConfluencies}].filter(group=>group.options.length>1).map(group=>({...group,set:update=>{group.set(update);clearFocus()}}))
 const sampleCount=new Set(visible.filter(r=>r.sample!==UNASSIGNED).map(r=>sampleKey(r.run_id,r.sample))).size

 const hasFilters=runFilter!=='all'||effectiveSeries!=='all'||effectiveTime!=='all'||cellLines!==null||confluencies!==null||chosenAssays!==null||conditionFocus!==null

 const figureOptions=<section className="figure-options"><h4>Figure &amp; export</h4><div className="figure-settings-grid"><label>Figure style<select aria-label="Figure style" value={presentation.figureTheme} onChange={e=>{const value=e.target.value as Presentation['figureTheme'];setPresentation(current=>({...current,figureTheme:value}))}}>{FIGURE_THEMES.map(name=><option key={name} value={name}>{figureTheme(name).label} · {figureTheme(name).detail}</option>)}</select></label><label>Publication width<select aria-label="Publication width" value={preset} onChange={e=>setPreset(e.target.value as 'single'|'double')}>{(['single','double'] as const).map(name=>{const {format}=figureTheme(presentation.figureTheme);return <option key={name} value={name}>{name==='single'?'Single column':'Double column'} · {format[name]} mm · ≥{format.pt} pt</option>})}</select></label><label className="inline-check"><input type="checkbox" checked={showExcluded} onChange={e=>setShowExcluded(e.target.checked)}/>Show left-out wells as crosses</label><label className="inline-check"><input type="checkbox" checked={presentation.exportNotes} onChange={e=>{const exportNotes=e.target.checked;setPresentation(current=>({...current,exportNotes}))}}/>Notes under exported figures</label><button className="quiet-button" onClick={()=>window.print()}>Print current view / Save PDF</button></div>{figureTheme(presentation.figureTheme).journal&&<p>Widths and text size of {figureTheme(presentation.figureTheme).journal}. Journals change these: check the author guide before you submit.</p>}</section>
 const appearance=<FigureAppearance open={appearanceOpen} onToggle={setAppearanceOpen} presentation={presentation} onChange={setPresentation} series={colorDomain} labelFor={displayLabel} storageNotice={storageNotice} onUndo={undoPresentation} canUndo={canUndoPresentation} onResetOrder={()=>{setPreviousOrder(assays);setPresentation(current=>({...current,order:[]}));setLayoutStatus('Alphabetical plot order restored.')}}>
  {allGenes&&<section className="gene-layout-options"><h4>Gene grid</h4><div className="appearance-options"><label>Columns<select aria-label="Gene dashboard columns" value={geneColumns} onChange={e=>setGeneColumns(e.target.value)}><option value="auto">Automatic</option><option value="2">2</option><option value="3">3</option><option value="4">4</option></select></label><label className="inline-check"><input type="checkbox" checked={pinnedOnly} onChange={event=>setPinnedOnly(event.target.checked)}/>Pinned genes only</label><label className="inline-check"><input type="checkbox" checked={presentation.plotDefaults[sharedKind].axes.sharedY} onChange={e=>setSharedY(e.target.checked)}/>Same y-axis for all genes</label>{previousOrder&&<button className="quiet-button" onClick={()=>{setPresentation(current=>({...current,order:previousOrder}));setPreviousOrder(null);setLayoutStatus('Previous plot order restored.')}}>Undo reorder</button>}</div></section>}
  {figureOptions}
 </FigureAppearance>
 const modeToggle=<div className="segmented" role="group" aria-label="Dashboard mode"><button aria-pressed={mode==='overview'} onClick={()=>setMode('overview')}>Explore</button><button aria-pressed={mode==='report'} onClick={()=>setMode('report')}>Figure builder</button></div>
 const setBars=(bars:boolean)=>setPresentation(current=>({...current,bars}))
 const viewToggle=<div className="segmented"><button aria-pressed={!presentation.bars} onClick={()=>setBars(false)}>{times.length?'Time course':'Dots'}</button><button aria-pressed={presentation.bars} title={`Bars start at ${presentation.plotDefaults.expression.axes.yScale==='log2'?'1×, no change':'0'}`} onClick={()=>setBars(true)}>Bars</button></div>
 const ctDotsChoice=hasDotChoice(ctWells)&&<CtDotsToggle value={presentation.ctDots} onChange={ctDots=>setPresentation(current=>({...current,ctDots}))}/>
 const significanceSelect=<SignificanceSelect value={presentation.significance} onChange={significance=>setPresentation(current=>({...current,significance}))}/>
 const panelStyle=presentation.plotDefaults[geneView].style,panelPoints=(assay:string)=>(geneView==='expression'?normalizedPoints(assay):rawPoints(assay)).points
 const panelsHoldBackTwo=allGenes&&panelStyle.errorBars==='auto'&&panelAssays.some(assay=>holdsBackTwo(culturesPerPlace(panelPoints(assay)),panelStyle.errorBars))
 const errorBarSelect=<ErrorBarSelect style={presentation.plotDefaults[allGenes?geneView:tab==='target'?'ct':'expression'].style} onChange={choice=>setPresentation(current=>setErrorBars(current,style=>withErrorBars(style,choice)))}/>
 const filterBar=<DashboardFilters runs={runs.map(run=>({value:run.id,label:displayLabel(run.name)}))} run={runFilter} onRun={value=>{clearFocus();setRunFilter(value);setSeriesFilter('all');setTimeFilter('all')}}
  series={allSeries.map(series=>({value:series,label:`${seriesLabel(series)}${availableSeries.has(series)?'':' · not in this run'}`,disabled:!availableSeries.has(series)}))} serie={effectiveSeries} onSeries={value=>{clearFocus();setSeriesFilter(value);setTimeFilter('all')}}
  times={times.map(([key,m])=>({value:key,label:`${m.time_unit==='hour'?'Hour':'Day'} ${m.timepoint}`}))} time={effectiveTime} onTime={value=>{clearFocus();setTimeFilter(value)}}
  factors={factorGroups} genes={assays} selectedGenes={selectedAssays} onGenes={setChosenAssays} cultures={sampleCount} hasFilters={hasFilters} onReset={resetFilters} onEditSamples={onSamples}>
  {!allGenes&&!stability&&modeToggle}{appearance}{allGenes&&<button className="quiet-button" disabled={!panelAssays.length} onClick={()=>window.print()}>Export PDF ↗</button>}
 </DashboardFilters>

 const expressionEmpty=<div className="expression-empty">
    <h3>{!candidates.length?'Fold changes have not been calculated yet':!runAnalyses.length?'No fold changes saved for this run':'No saved fold changes for these genes'}</h3>
  <p>{!candidates.length?'The Ct values are imported, but nothing was normalized yet. Choose reference genes and controls, then calculate each run.':!runAnalyses.length?'Saved expression results exist for other runs. Set up this run, or choose All runs to see the existing results.':'These genes have no saved expression result under the selected run settings. Check the reasons below, or open the setup to calculate them.'}</p>
  <div className="expression-empty-actions"><button onClick={openSetup}>Set up expression</button><button className="quiet-button" onClick={()=>{setGeneKind('ct');setOverviewKind('raw');setTab('target');setMode('overview')}}>Show raw Ct</button>{candidates.length>0&&!runAnalyses.length&&<button className="text-button" onClick={resetFilters}>Show all runs</button>}</div>
 </div>

 const allGenesView=<section className="all-genes-dashboard"><div className="all-genes-controls dashboard-view-toolbar"><label>Find gene<input type="search" aria-label="Find gene in dashboard" placeholder="Find a gene…" value={geneSearch} onChange={event=>setGeneSearch(event.target.value)}/></label><div className="segmented" role="group" aria-label="Gene values"><button aria-pressed={geneView==='expression'} onClick={()=>setGeneKind('expression')}>Expression</button><button aria-pressed={geneView==='ct'} onClick={()=>setGeneKind('ct')}>Raw Ct</button></div>{(geneView==='ct'||panelAssays.length>0)&&<>{geneView==='ct'?ctDotsChoice:viewToggle}{errorBarSelect}{panelsHoldBackTwo&&<button className="text-button" title="With two cultures, error bars are only drawn when you ask for them." onClick={showAllErrorBars}>Show them for 2 cultures</button>}{geneView==='expression'&&significanceSelect}</>}{pinnedOnly&&<span className="pinned-view-note">Pinned only</span>}</div>
  {panelAssays.length>0&&gridHeader(geneView,<p className="grid-note screen-only">{geneView==='expression'?'Target genes with saved results; the reference genes are under Raw Ct. Click a dot to see its calculation.':'All selected genes, including the reference genes.'} Drag ⠿ or use the arrows to reorder, ☆ to pin.</p>)}<p className="layout-status" role="status">{layoutStatus}</p>
  <div className="gene-panel-grid" data-columns={geneColumns} style={geneColumns==='auto'?undefined:{gridTemplateColumns:`repeat(${Math.max(1,Math.min(Number(geneColumns),panelAssays.length))},minmax(0,1fr))`}}>{panelAssays.length?panelAssays.flatMap((assay,index)=>[genePanel(assay,index),...(geneView==='expression'&&explained?.assay===assay?[calculationCard(assay)]:[])]):geneView==='expression'&&(!candidates.length||!runAnalyses.length||searchedAssays.length>0)?expressionEmpty:<div className="dashboard-empty"><p>No genes match this view. Check the search, the pins and the selected genes.</p><button className="quiet-button" onClick={()=>{setGeneSearch('');setPinnedOnly(false);setChosenAssays(null)}}>Show all genes</button></div>}</div>{candidates.length>0&&runAnalyses.length>0&&missingNote(missingAssays)}</section>

 const threshold=<label className="inline-check"><input type="checkbox" checked={showThreshold} onChange={e=>setShowThreshold(e.target.checked)}/>Effect threshold</label>
 const inspector=<section className="assay-inspector" id="assay-inspector" aria-label={`Results for ${effectiveAssay}`}><div className="inspector-heading"><label className="gene-select">Gene<select aria-label="Inspect gene" value={effectiveAssay} onChange={e=>inspect(e.target.value)}>{selectedAssays.map(a=><option key={a}>{a}</option>)}</select></label>
  <nav className="inspector-tabs" aria-label="Views of this gene">{[['expression','Expression'],['target','Target Ct'],['reference','Reference Ct'],['quality','QC review'],['statistics','Statistics']].map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</nav></div>
  {cellContext&&<p className="inspector-context">Selected cell: {cellContext} <button className="text-button" onClick={()=>{clearFocus();setRunFilter('all');setSeriesFilter('all');setTimeFilter('all')}}>Show all conditions</button></p>}
  {tab==='expression'&&(onlyReference(effectiveAssay)?<p>This gene is a reference gene in the selected settings. Its measurements are under Reference Ct.</p>:!activeAnalyses.length?<>{expressionEmpty}{candidates.length>0&&runAnalyses.length>0&&missingNote([effectiveAssay])}</>:<><div className="inspector-layout">{normalizedFigure(effectiveAssay,<>{viewToggle}{errorBarSelect}{significanceSelect}{threshold}</>)}{readout('expression',effectiveAssay)}</div>
   <details className="calculation" open={calculationOpen} onToggle={event=>setCalculationOpen(event.currentTarget.open)}><summary>How was this calculated?<span>Click a dot, or open this to follow one culture from its wells to its fold change.</span></summary>{calculationOpen&&calculation(effectiveAssay)}</details></>)}
  {tab==='target'&&<div className="inspector-layout">{rawFigure(effectiveAssay,false,<>{ctDotsChoice}{errorBarSelect}</>)}{readout('ct',effectiveAssay)}</div>}
  {tab==='reference'&&<><p className="dashboard-footnote">Reference genes used for this gene. A shift in raw Ct alone does not show whether a reference gene is stable.</p>{refForFocus.length>0&&<div className="ct-dots-bar">{ctDotsChoice}</div>}<div className="figure-grid">{refForFocus.map(a=>rawFigure(a))}</div></>}
  {tab==='quality'&&<><QualityPanel experiment={experiment} assay={effectiveAssay} run={runFilter} onChange={onQuality} onPreview={onPreview}/><h4>Technical controls · {effectiveAssay}</h4><p className="dashboard-footnote">The run filter applies here; the condition and time filters do not.</p>{rawFigure(effectiveAssay,true)}<DistributionDiagnostics analyses={activeAnalyses} currentRevision={revision} runName={runName}/></>}
  {tab==='statistics'&&<>{!activeAnalyses.length&&<p>No statistical result is available for this gene and run.</p>}{activeAnalyses.map(r=><section key={r.analysis_id??r.run_id}><h4>{effectiveAssay} · {shortRun(r.run_id)}</h4>{stale(r)&&<p className="stale-note">These statistics are out of date. Recalculate before interpreting them.</p>}<StatisticsResults result={r.statistics}/><DistributionDiagnostics analyses={[r]} currentRevision={revision} runName={runName}/></section>)}</>}
 </section>

 const heatmapKind=<div className="segmented" role="group" aria-label="Heatmap values"><button aria-pressed={!rawOverview} onClick={()=>setOverviewKind('expression')}>Fold change</button><button aria-pressed={rawOverview} onClick={()=>setOverviewKind('raw')}>Raw Ct</button></div>
 const overviewView=<div className="overview-layout">{inspector}
  <OverviewHeatmap records={scope} annotations={annotations} targets={rawOverview?selectedAssays:targets} availability={availability} raw={rawOverview} kindToggle={heatmapKind} empty={!rawOverview&&!runAnalyses.length?'No fold changes are saved for this selection yet.':undefined} exclusions={experiment.measurement_exclusions} sampleExclusions={Object.fromEntries([...runSettings].map(([run,result])=>[run,result.excluded_samples??[]]))} onInspect={(assay,context)=>{if(context){setConditionFocus(context.condition);setRunFilter(context.run);setSeriesFilter(context.series);setTimeFilter(context.time);setCellContext(context.label)}else clearFocus();inspect(assay,rawOverview?'target':'expression')}}/>
 </div>

 const stabilityView=<>
  <StabilityView title={experiment.name} records={scope} measured={measured} unnamed={unnamedGenes} reading={reading.length>0} onLayout={onLayout} genes={stabilityGenes} included={usableWell} groupOf={r=>analysisGroup(metadata(r))}
   presentation={presentation} onGenes={onStabilityGenes} renderCt={assay=>rawFigure(assay)} ctDotsChoice={ctDotsChoice}/>
 </>

 const reportView=<section className="report-figures" data-preset={preset}><div className="section-heading"><div><h3>Figure builder</h3><p>The selected genes and filters decide what is in the report. Each figure comes with its data, methods and quality status.</p></div><button onClick={()=>window.print()}>Print selected report / Save PDF</button></div><div className="report-controls">{[['expression','Expression'],['target','Target Ct'],['reference','Reference Ct']].map(([id,label])=><label className="inline-check" key={id}><input type="checkbox" checked={reportKinds.includes(id)} onChange={e=>setReportKinds(current=>e.target.checked?[...current,id]:current.filter(v=>v!==id))}/>{label}</label>)}{viewToggle}{errorBarSelect}{significanceSelect}{(reportKinds.includes('target')||reportKinds.includes('reference'))&&ctDotsChoice}</div>
  {reportKinds.includes('expression')&&(!runAnalyses.length?expressionEmpty:<><h4>Expression</h4>{gridHeader('expression',<p className="grid-provenance">Reference genes: {[...new Set(candidates.flatMap(r=>r.reference_assays))].join(' + ')||'—'} · {staleCount?'Some saved results are out of date; recalculate before reporting.':provisional?'Provisional: QC findings or the replicates still need a check.':'Saved results with reviewed QC.'}</p>)}<div className="figure-grid normalized-report">{targets.filter(hasResult).map(a=>normalizedFigure(a))}</div>{missingNote(targets.filter(a=>!hasResult(a)))}</>)}
  {reportKinds.includes('target')&&<><h4>Target Ct</h4>{gridHeader('ct',<p className="grid-provenance">Raw Ct as measured; no normalization. {provisional?'Provisional: QC findings or the replicates still need a check.':'QC findings reviewed.'} Each panel lists its own missing and excluded wells.</p>)}<div className="figure-grid target-ct-grid">{targets.map(a=>rawFigure(a))}</div></>}
  {reportKinds.includes('reference')&&<><h4>Reference Ct</h4>{gridHeader('ct',<p className="grid-provenance">Raw Ct as measured; no normalization. {provisional?'Provisional: QC findings or the replicates still need a check.':'QC findings reviewed.'} Each panel lists its own missing and excluded wells.</p>)}<div className="figure-grid housekeeping-ct-grid">{housekeeping.map(a=>rawFigure(a))}</div></>}
 </section>

 return <div className="research-dashboard" id="analysis-results" data-mode={allGenes?'genes':mode} data-preset={allGenes?'single':preset}>
  {snapshot&&<div className="snapshot-banner">Saved calculation from History · {snapshot.target_assay}. The raw data shown is the current data.<button className="quiet-button" onClick={onClearSnapshot}>Return to the current results</button></div>}
  <StatusBanner status={status} entries={checkEntries} note={statusNote}/>
  {rebuildStatus&&<div className="rebuild-status" role="status">{rebuildStatus}{rebuildErrors.length>0&&<details><summary>Genes without a result</summary><ul>{rebuildErrors.map((e,i)=><li key={i}>{e.target_assay??shortRun(e.run_id??'')}: {e.reason}</li>)}</ul></details>}</div>}
  {filterBar}
  {!selectedAssays.length?<div className="dashboard-empty">No genes selected. Select genes or reset the filters.</div>:allGenes?allGenesView:stability?stabilityView:mode==='overview'?overviewView:reportView}
  <details className="study-details"><summary>About the experiment</summary><p>Time origin: {experiment.experiment_design?.time_origin||'not recorded'}. One replicate is: {experiment.experiment_design?.experimental_unit||'not recorded'}. What replicates share: {isAnswered(design)?ANSWERS.find(answer=>answer.value===answerOf(design))!.label.toLowerCase():'not answered yet, so p-values wait'}.</p><p>Reference-gene evidence: {experiment.experiment_design?.reference_validation_note||'not recorded'}. Efficiency evidence: {experiment.experiment_design?.efficiency_note||'not recorded'}.</p><button className="quiet-button" onClick={onSamples}>Edit samples &amp; setup</button></details>
  <details className="dashboard-analysis-register"><summary>Saved results &amp; settings</summary><p>The latest settings of each run are shown. Older ones are in History.</p><div className="results-table-wrap"><table><thead><tr><th>Gene</th><th>Run</th><th>State</th><th>Reference genes</th><th>Control samples</th><th>Saved / result ID</th></tr></thead><tbody>{availability.map(a=><tr key={`${a.run}:${a.assay}`}><td>{a.assay}</td><td>{shortRun(a.run)}</td><td>{a.result?a.stale?'Out of date':'Current':a.reason}</td><td>{a.result?.reference_assays.join(', ')}</td><td>{a.result?.baseline_samples?.join('; ')}</td><td>{a.result?.created_at}<small>{a.result?.analysis_id}</small></td></tr>)}</tbody></table></div></details>
 </div>
}
