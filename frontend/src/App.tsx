import { useEffect, useRef, useState, useCallback } from 'react'
import './App.css'
import './workflow.css'
import './theme.css'
import './workspace.css'
import './setup.css'
import './shell.css'
import './results.css'
import { Logo } from './Logo'
import { ExperimentHighlights, ExperimentSummary, ExperimentTitle } from './ExperimentHeader'
import { apiErrorMessage } from './apiErrors'

import type { AnalysisResult, AnalysisType, Experiment, LayoutChange, Project, RawRecord, Run, SampleMetadata, ExperimentDesign, QualityChange, ExclusionPreview } from './types'
import {ExperimentTypeChoice,ExperimentTypeQuestion} from './ExperimentType'
import {DesignPanel} from './DesignPanel'
import {sampleAnnotation,analysisGroup,coherentAnalyses} from './plotData'
import type {ExclusionChange} from './excludedWells'
import {calculatesAgain,confirmationMessage} from './confirmation'
import {EMPTY_DESIGN,editedDesign,testOf,withAnswer,type Answer} from './replicateQuestion'
import {serverProblem,type ServerDescription} from './backendCheck'
import {readingSummary} from './replicateReading'
import { Dashboard } from './Dashboard'
import {ExperimentLibrary} from './ExperimentLibrary'
import {SampleMappingPanel} from './SampleMappingPanel'
import {GeneExplorer} from './GeneExplorer'
import {HistoryPanel} from './HistoryPanel'
import {calculationKey,type VersionEntry} from './historyGroups'
import {ExcelDownload} from './ExcelDownload'
import {NormalizationStep} from './NormalizationStep'
import {PlateCheck} from './PlateCheck'
import {PlateLayoutPanel} from './PlateLayoutPanel'
import {NumberSamplesStep,NumberedSamplesNotice} from './SampleNumbering'
import {suggestReferences} from './referenceGenes'
import {StatisticsView} from './StatisticsView'
import {UploadPanel} from './UploadPanel'
import {useWindowFileDrop} from './fileDrop'
import {useUploadDialog} from './useUploadDialog'
import {addFiles,fileKey,importReport,uploadRequests,type ImportFailure,type UploadMode,type UploadOutcome,type UploadRequest} from './uploads'
import {AddPlatesPanel} from './AddPlatesPanel'
import {experimentFiles,withoutExtension} from './plates'
import {controlsBySample,savedRunSetup,type RunSetup} from './runSetup'
import {allControls,conditionRows,controlIssues,currentControls,fillControls,sameControls,type ComparisonControls} from './comparisonControls'
import {carriedExclusions,controlsNow,currentGroups,followControls,sampleWells} from './carryOver'
import {ReplicateSplits,type SplitChange} from './ReplicateSplits'
import type {PlateChecks} from './OverviewChecks'
import {readSetupDraft,setupSamples,suggestedBaselineSamples,type AnalysisSetupDraft} from './setupSamples'

const API_ROOT = (import.meta.env.VITE_API_ROOT ?? '').replace(/\/$/, '')
// Plate & samples comes first: what the workbench read, well by well, before any result built on it.
const RESULT_TABS = [['plate', 'Plate & samples'], ['dashboard', 'Overview'], ['genes', 'All genes'], ['statistics', 'Statistics'], ['history', 'History']] as const
const SETUP_STEPS = [['samples', 'Check samples'], ['setup', 'Choose comparisons'], ['review', 'Review & calculate']] as const
const UNASSIGNED_SAMPLE = 'Unassigned sample'
/** Wells that can enter a normalization: named, measured and not a technical control. */
const analysable = (annotations: Record<string, SampleMetadata> | undefined) => (record: RawRecord) =>
  record.sample !== UNASSIGNED_SAMPLE && record.assay !== 'Unassigned assay' && sampleAnnotation(annotations, record.run_id, record.sample).role !== 'technical_control'
type Page = 'library' | 'genes' | 'experiment'

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_ROOT}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(apiErrorMessage(body, res.status))
  }
  return res.json() as Promise<T>
}

function App() {
  const [page,setPage]=useState<Page>('library')
  const [libraryLoading,setLibraryLoading]=useState(true)
  const [libraryError,setLibraryError]=useState('')
  const [uploadOpen,setUploadOpen]=useState(false)
  const [uploadDestination,setUploadDestination]=useState('')
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProjectId, setSelectedProjectId] = useState('')
  const [selectedExperimentId, setSelectedExperimentId] = useState('')
  const [detail, setDetail] = useState<Experiment | null>(null)
  const [selectedRunId, setSelectedRunId] = useState('')
  const [projectName, setProjectName] = useState('My qPCR project')
  const [uploadName, setUploadName] = useState('')
  const [uploadFiles, setUploadFiles] = useState<File[]>([])
  const [uploadMode, setUploadMode] = useState<UploadMode|null>(null)
  const [uploadFailures, setUploadFailures] = useState<ImportFailure[]>([])
  // What a batch import added, shown in the library (the status bar belongs to the experiment page).
  const [libraryNotice, setLibraryNotice] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState('')
  const [analysisConfig, setAnalysisConfig] = useState({
    targetAssay: '',
    referenceAssays: [] as string[],
    baselineSample: '',
  })
  const [activeTab, setActiveTab] = useState('dashboard')
  // The tab an experiment opens on once loaded: Overview, or Plate & samples right after an import.
  const landingTab = useRef<string | null>(null)
  const [comparisonControls, setComparisonControls] = useState<ComparisonControls>({})
  const [technicalSamples, setTechnicalSamples] = useState<string[]>([])
  const [sampleMetadata, setSampleMetadata] = useState<Record<string, SampleMetadata>>({})
  const [sampleInstances, setSampleInstances] = useState<Record<string,SampleMetadata>>({})
  const [designDraft,setDesignDraft]=useState<ExperimentDesign|null>(null)
  const [mappingDirty,setMappingDirty]=useState(false)
  const [layoutDirty,setLayoutDirty]=useState(false)
  const [setupEdited,setSetupEdited]=useState(false)
  const setupDrafts=useRef<Record<string,AnalysisSetupDraft>>({})
  const [analyseAll, setAnalyseAll] = useState(true)
  const [sampleGroups, setSampleGroups] = useState<Record<string, string>>({})
  const [excludedSamples, setExcludedSamples] = useState<Record<string, string>>({})
  // Excluded in the last calculation, while it is no longer certain which wells that means.
  const [exclusionsToCheck, setExclusionsToCheck] = useState<string[]>([])
  const [hitThreshold, setHitThreshold] = useState(1.5)
  const [versions, setVersions] = useState<{id: string; created_at: string; result: AnalysisResult}[]>([])
  const [historicalEntry, setHistoricalEntry] = useState<VersionEntry | null>(null)
  const historicalResult = historicalEntry?.result ?? null
  const [selectedStatistics, setSelectedStatistics] = useState<AnalysisResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [typeBusy, setTypeBusy] = useState(false)
  const [numberingBusy, setNumberingBusy] = useState(false)
  const [analysisError, setAnalysisError] = useState('')
  const [backendIssue, setBackendIssue] = useState('Checking backend compatibility…')
  const [importing, setImporting] = useState(false)
  const shouldScrollToResults = useRef(false)
  const openExperiment = useRef('')
  const rebuilding = useRef<{id:string;result:ReturnType<typeof recalculate>}|null>(null)

  const configureRun=useCallback((experiment:Experiment,runId:string,history:{id:string;created_at:string;result:AnalysisResult}[]=[],restore=false)=>{
    setAnalysisError('')
    setSetupEdited(false)
    const draftKey=JSON.stringify([experiment.id,runId])
    if(restore)delete setupDrafts.current[draftKey]
    setSelectedRunId(runId)
    const saved = experiment.analysis_result?.run_id === runId ? experiment.analysis_result : history.find(v=>v.result.run_id===runId)?.result??null
    setHistoricalEntry(null)
    const records = (experiment.raw_records ?? []).filter(r => r.run_id === runId)
    const samples = [...new Set(records.map(r => r.sample))].filter(name => name !== UNASSIGNED_SAMPLE)
    const controls = experiment.sample_instances ? samples.filter(name=>sampleAnnotation(experiment.sample_instances,runId,name).role==='technical_control') : saved?.technical_control_samples ?? samples.filter(name => sampleAnnotation(experiment.sample_instances,runId,name).role === 'technical_control' || (!experiment.sample_instances&&experiment.sample_roles?.[name] === 'technical_control'))
    setTechnicalSamples(controls)
    const present = <T,>(values: Record<string, T>) => Object.fromEntries(Object.entries(values).filter(([name]) => samples.includes(name)))
    const suggestedGroups = Object.fromEntries(samples.map(name => [name, controls.includes(name) ? '' : analysisGroup(sampleAnnotation(experiment.sample_instances,runId,name))]))
    const groups = currentGroups(saved,experiment.sample_instances,runId,suggestedGroups)
    // Saved choices follow the wells they were made for: a sample may have been renamed or split again since.
    const wells = sampleWells(records,runId)
    const carried = carriedExclusions(saved?.exclusion_reasons ?? {},saved?.sample_wells ?? {},wells)
    const exclusions = present(carried.exclusions)
    setExclusionsToCheck(carried.unclear)
    const rowsFor = (excluded: Record<string, string>) => setupSamples(experiment,experiment.sample_instances??{}).filter(row=>row.run===runId&&!controls.includes(row.name)&&!Object.hasOwn(excluded,row.name))
    const analysedRows = rowsFor(exclusions)
    const analysedGroups = Object.fromEntries(analysedRows.map(row=>[row.name,groups[row.name]??'']))
    const before = {controls:saved?.comparison_controls??{},groups:saved?.sample_groups??{},wells:saved?.sample_wells??{}}
    const suggested = fillControls(analysedRows,groups,suggestedBaselineSamples(analysedRows))
    const shared = saved?.baseline_samples ?? (saved?.baseline_sample ? [saved.baseline_sample] : [])
    // Results saved before controls were chosen per condition: each condition gets the saved controls at its dose.
    setComparisonControls(Object.keys(before.controls).length?controlsNow(before,analysedGroups,wells,suggested):shared.length?fillControls(analysedRows,groups,followControls(shared,before,analysedGroups,wells),true):suggested)
    // Samples added to the run after its last analysis (a later plate) start from their suggested condition.
    setSampleGroups(groups)
    setExcludedSamples(exclusions)
    setHitThreshold(saved?.hit_threshold ?? 1.5)
    setAnalysisConfig(
      saved
        ? {
            targetAssay: saved.target_assay,
            referenceAssays: saved.reference_assays,
            baselineSample: saved.baseline_sample,
          }
        : { targetAssay: '', referenceAssays: suggestReferences([...new Set(records.filter(analysable(experiment.sample_instances)).map(r => r.assay))].sort()), baselineSample: '' },
    )
    setAnalyseAll(!saved||Boolean(saved.batch_id))
    const memoryDraft=setupDrafts.current[draftKey]
    const draft=(memoryDraft?.context_revision===experiment.context_revision?memoryDraft:null)??(!restore?readSetupDraft(experiment,runId):null)
    if(draft){setExclusionsToCheck([]);setAnalysisConfig(draft.analysisConfig);setComparisonControls(draft.comparisonControls&&Object.keys(draft.comparisonControls).length?draft.comparisonControls:fillControls(rowsFor(draft.excludedSamples),groups,draft.baselineSamples,true));setExcludedSamples(draft.excludedSamples);setHitThreshold(draft.hitThreshold);setAnalyseAll(draft.analyseAll??true);setSetupEdited(true)}
  },[])

  useUploadDialog(uploadOpen,importing,setUploadOpen)

  const selectedProject = projects.find((project) => project.id === selectedProjectId) ?? null
  const activeExperimentId = selectedProject?.experiments.some((item) => item.id === selectedExperimentId)
    ? selectedExperimentId
    : selectedProject?.experiments[0]?.id ?? ''
  const listedExperiment =
    selectedProject?.experiments.find((experiment) => experiment.id === activeExperimentId) ?? null
  const selectedExperiment =
    detail?.id === activeExperimentId
      ? { ...(listedExperiment ?? detail), ...detail }
      : listedExperiment
  const runs = selectedExperiment?.parsed_summary?.runs ?? []
  const selectedRun = runs.find((run) => run.id === selectedRunId) ?? null
  useEffect(() => { openExperiment.current = activeExperimentId }, [activeExperimentId])
  const runRecords = selectedRun
    ? (selectedExperiment?.raw_records ?? []).filter((record) => record.run_id === selectedRun.id)
    : []
  const assayOptions = [...new Set(runRecords.filter(analysable(sampleInstances)).map((record) => record.assay).filter(Boolean))].sort()
  const sampleOptions = [...new Set(runRecords.map((record) => record.sample).filter(sample => sample && sample !== UNASSIGNED_SAMPLE))].sort()
  const inSetup = activeTab === 'layout' || activeTab === 'samples' || activeTab === 'setup' || activeTab === 'review'
  const layoutChecks = selectedExperiment?.layout_checks ?? []
  // Nothing to normalize until the scientist says which sample is in which well.
  const layoutNeeded = layoutChecks.some(check => check.blocking) || (layoutChecks.length > 0 && !assayOptions.length)
  const layoutSuggestions = selectedExperiment?.layout_suggestions ?? []
  const analysisType = selectedExperiment?.analysis_type
  // A stability experiment compares raw Ct: there is no normalization step.
  const stability = analysisType?.type === 'reference_stability'
  const typeQuestion = Boolean(analysisType?.suggestion && !analysisType.confirmed)
  const setupSteps = stability ? SETUP_STEPS.filter(([step]) => step !== 'setup') : SETUP_STEPS
  const setupIndex=setupSteps.findIndex(([step])=>step===(activeTab==='layout'?'samples':activeTab))

  useEffect(() => {
    void loadProjects()
    void checkBackend()
  }, [])

  useEffect(() => {
    if (shouldScrollToResults.current && detail?.analysis_result?.analysis_id) {
      shouldScrollToResults.current = false
      document.getElementById('analysis-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [detail?.analysis_result?.analysis_id])

  useEffect(() => {
    if (!selectedProjectId || !activeExperimentId) return

    let active = true
    void apiFetch<{id: string; created_at: string; result: AnalysisResult}[]>(
      `/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/analyses`,
    ).then(value => { if (active) setVersions(value) }).catch(() => { if (active) setStatus('Could not load analysis history.') })
    void apiFetch<Experiment>(
      `/api/projects/${selectedProjectId}/experiments/${activeExperimentId}`,
    )
      .then((value) => {
        if (active) {
          setDetail(value)
          setSelectedStatistics(null)
          setDesignDraft(null);setMappingDirty(false);setLayoutDirty(false)
          setActiveTab(landingTab.current ?? 'dashboard')
          landingTab.current = null
          setSampleMetadata(value.sample_metadata ?? {})
          setSampleInstances(value.sample_instances ?? {})
          setHistoricalEntry(null)
          configureRun(value, value.analysis_result?.run_id ?? value.parsed_summary?.runs?.[0]?.id ?? '')
        }
      })
      .catch((error: unknown) => {
        if (active) setStatus(error instanceof Error ? error.message : 'Could not load experiment data')
      })
    return () => {
      active = false
    }
  }, [selectedProjectId, activeExperimentId, configureRun])

  async function checkBackend() {
    await apiFetch<ServerDescription>('/openapi.json').then(schema => setBackendIssue(serverProblem(schema)))
      .catch(() => setBackendIssue('Cannot check the backend connection. Start the qPCR backend, then refresh this page.'))
  }

  async function loadProjects() {
    setLibraryLoading(true);setLibraryError('')
    try {
      const data = await apiFetch<Project[]>('/api/projects')
      setProjects(data)
      setSelectedProjectId((current) =>
        data.some((project) => project.id === current) ? current : data[0]?.id ?? '',
      )
    } catch (error) {
      setLibraryError(error instanceof Error ? error.message : 'Could not load experiments.')
    } finally {setLibraryLoading(false)}
  }

  function showPage(next: Page) {
    setPage(next)
    if (next !== 'experiment') void loadProjects()
  }

  function openUpload() {
    setUploadDestination(selectedProjectId || projects[0]?.id || '')
    setUploadOpen(true)
  }

  function addUploadFiles(files: File[]) {
    setUploadFiles(current => addFiles(current, files))
    // New files may not belong together the way the earlier ones did: ask again.
    setUploadMode(null)
  }

  // Refused while importing (the list is being imported) and while a dialog such as plot settings is open.
  const fileDragOver = useWindowFileDrop(files => {
    addUploadFiles(files)
    if (!uploadOpen) openUpload()
  }, () => !importing && !document.querySelector<HTMLElement>('.app-shell')?.inert)

  function finishUpload(remaining: File[] = [], failures: ImportFailure[] = []) {
    setUploadFiles(remaining)
    setUploadFailures(failures)
    if (fileInput.current) fileInput.current.value = ''
    if (remaining.length) return
    setUploadMode(null)
    setUploadName('')
    setUploadOpen(false)
  }

  async function postUpload(projectId: string, request: UploadRequest<File>) {
    const form = new FormData()
    form.append('name', request.name)
    for (const file of request.files) form.append('files', file)
    form.append('combine', String(request.combine))
    const response = await fetch(`${API_ROOT}/api/projects/${projectId}/upload`, { method: 'POST', body: form })
    if (!response.ok) throw new Error(apiErrorMessage(await response.json().catch(() => null), response.status))
    return await response.json() as { id: string; record_count: number; warnings: string[]; runs: Run[]; files: string[]; numbering_problem?: string | null }
  }

  async function uploadProject() {
    if (uploadDestination) return uploadDestination
    const created = await apiFetch<{ id: string }>('/api/projects', {
      method: 'POST', body: JSON.stringify({ name: projectName.trim() || 'My qPCR project' }),
    })
    // Keep the created project as the destination if parsing fails, so retrying does not create duplicates.
    setUploadDestination(created.id)
    await loadProjects()
    return created.id
  }

  async function importOne(projectId: string, request: UploadRequest<File>) {
    const result = await postUpload(projectId, request)
    // From here the files are imported. loadProjects reports its own errors, so a failed refresh cannot leave
    // them in the panel to be imported twice.
    await loadProjects()
    setSelectedProjectId(projectId)
    setHistoricalEntry(null)
    setVersions([])
    setSelectedExperimentId(result.id)
    // A new import starts where the scientist can check how the workbench read the plate.
    landingTab.current = 'plate'
    setActiveTab('plate')
    setPage('experiment')
    const plates = result.runs.reduce((count, run) => count + (run.plates?.length ?? 1), 0)
    setStatus(`Imported ${result.record_count} measurements from ${plates} plate(s) in ${result.runs.length} run(s).${result.numbering_problem ? ` ${result.numbering_problem}` : ''}`)
    finishUpload()
  }

  /** One experiment per file. A file that fails stays in the panel with its reason; the others are kept. */
  async function importSeparately(projectId: string, requests: UploadRequest<File>[]) {
    let outcomes: UploadOutcome<File>[] = []
    for (const [index, request] of requests.entries()) {
      setStatus(`Importing ${index + 1} of ${requests.length}: ${request.files[0].name}…`)
      const error = await postUpload(projectId, request).then(() => null, (reason: unknown) => reason instanceof Error ? reason.message : 'Upload failed')
      outcomes = [...outcomes, { request, error }]
    }
    const report = importReport(outcomes)
    await loadProjects()
    setSelectedProjectId(projectId)
    setPage('library')
    setLibraryNotice(report.imported.length ? `Imported ${report.imported.length} experiment${report.imported.length === 1 ? '' : 's'}: ${report.imported.join(', ')}. Open each one to set up its analysis.` : '')
    setStatus(report.failed.length ? report.message : '')
    finishUpload(outcomes.flatMap(outcome => outcome.error == null ? [] : outcome.request.files), report.failed)
  }

  async function addExperiment() {
    const requests = uploadRequests(uploadFiles, uploadMode, uploadName)
    if (!requests.length || importing) return
    setImporting(true)
    setUploadFailures([])
    setLibraryNotice('')
    setStatus('Importing workbook and detecting instrument runs…')
    try {
      const projectId = await uploadProject()
      if (requests.length === 1) await importOne(projectId, requests[0])
      else await importSeparately(projectId, requests)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Upload failed')
    } finally {
      setImporting(false)
    }
  }

  /** The setup as it is on screen, to be kept while the experiment changes. */
  const setupDraft=(changes:Partial<AnalysisSetupDraft>={}):AnalysisSetupDraft=>({analysisConfig,baselineSamples,comparisonControls,excludedSamples,hitThreshold,analyseAll,context_revision:selectedExperiment?.context_revision,...changes})
  /** After wells got other names: choices that were not calculated yet follow their wells; saved ones do so in configureRun. */
  function reconfigure(value:Experiment,run:string) {
    if(setupEdited&&run===selectedRunId){
      const annotations=value.sample_instances??{},names=[...new Set((value.raw_records??[]).filter(record=>record.run_id===run&&record.sample!==UNASSIGNED_SAMPLE).map(record=>record.sample))]
      const wells=sampleWells(value.raw_records??[],run),earlier=sampleWells(runRecords,run),carried=carriedExclusions(excludedSamples,earlier,wells).exclusions
      const after=Object.fromEntries(names.filter(name=>!Object.hasOwn(carried,name)&&sampleAnnotation(annotations,run,name).role!=='technical_control').map(name=>[name,analysisGroup(sampleAnnotation(annotations,run,name))]))
      const rows=setupSamples(value,annotations).filter(row=>row.run===run&&Object.hasOwn(after,row.name))
      const controls=controlsNow({controls:activeControls,groups:withoutExcluded(sampleGroups),wells:earlier},after,wells,fillControls(rows,after,suggestedBaselineSamples(rows)))
      setupDrafts.current[JSON.stringify([value.id,run])]=setupDraft({comparisonControls:controls,baselineSamples:allControls(controls),excludedSamples:carried,context_revision:value.context_revision})
    }
    configureRun(value,run,versions,!setupEdited)
  }
  const withoutExcluded=(groups:Record<string,string>)=>Object.fromEntries(Object.entries(groups).filter(([name])=>!Object.hasOwn(excludedSamples,name)))
  /** Shows a saved experiment; false when the scientist has opened another one in the meantime. */
  function applyExperiment(value:Experiment) {
    if(openExperiment.current!==value.id)return false
    setDetail(value);setSampleInstances(value.sample_instances??{});setSampleMetadata(value.sample_metadata??{})
    return true
  }
  async function addPlates(files:File[],combineInto:string) {
    const experimentId=activeExperimentId
    const path=`/api/projects/${selectedProjectId}/experiments/${experimentId}`
    const form=new FormData()
    for(const file of files)form.append('files',file)
    form.append('combine_into',combineInto)
    const response=await fetch(`${API_ROOT}${path}/plates`,{method:'POST',body:form})
    if(!response.ok)throw new Error(apiErrorMessage(await response.json().catch(()=>null),response.status))
    const value=await response.json() as Experiment
    void loadProjects()
    // The scientist may have opened another experiment while the plates were uploading.
    if(!applyExperiment(value))return
    // Keep unsaved setup edits, as switching runs does.
    if(selectedRunId&&setupEdited)setupDrafts.current[JSON.stringify([experimentId,selectedRunId])]=setupDraft()
    configureRun(value,combineInto||selectedRunId||value.parsed_summary?.runs?.[0]?.id||'',versions)
    setStatus(`Added ${files.map(file=>file.name).join(', ')}${combineInto?' to the combined run':' as a separate run'}. ${versions.length?'Recalculate results to include the new plate.':'Set up the analysis when you are ready.'}`)
  }
  async function saveAnnotations(values:Record<string,SampleMetadata>) {
    const value=await apiFetch<Experiment>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/sample-instances`,{method:'PATCH',body:JSON.stringify(values)})
    applyExperiment(value);void loadProjects()
    const metadata=(sample:string)=>sampleAnnotation(value.sample_instances,selectedRunId,sample)
    const groups=Object.fromEntries(sampleOptions.map(sample=>[sample,metadata(sample).role==='technical_control'?'':analysisGroup(metadata(sample))]))
    const rows=setupSamples(value,value.sample_instances??{}).filter(row=>row.run===selectedRunId&&row.metadata.role!=='technical_control'&&!Object.hasOwn(excludedSamples,row.name))
    const suggested=fillControls(rows,groups,suggestedBaselineSamples(rows))
    // Controls the scientist chose follow a renamed condition; untouched suggestions are made again from the new names and doses.
    setComparisonControls(setupEdited||versions.some(v=>v.result.run_id===selectedRunId)?controlsNow({controls:activeControls,groups:withoutExcluded(sampleGroups),wells:{}},withoutExcluded(groups),{},suggested):suggested)
    setSampleGroups(groups)
    setTechnicalSamples(sampleOptions.filter(sample=>metadata(sample).role==='technical_control'))
    setStatus('Sample mapping saved. Recalculate to apply it to expression results.')
  }
  async function saveLayout(change:LayoutChange) {
    const value=await apiFetch<Experiment>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/plate-layout`,{method:'PUT',body:JSON.stringify(change)})
    applyExperiment(value);void loadProjects()
    reconfigure(value,selectedRunId||change.run_id)
    setStatus(change.wells?'Plate layout saved. Check conditions and replicates in Check samples, then recalculate.':'Replicates confirmed.')
  }
  /** Numbers the samples of plates whose export names none, as the workbench proposes; Undo gives the wells back their names. */
  async function changeNumbering(undo:boolean) {
    if(!selectedExperiment)return
    setNumberingBusy(true)
    try {
      const path=`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/number-samples`
      // The revision the suggestion was shown at: if the experiment changed since, the server asks to look again.
      const value=await apiFetch<Experiment>(path,undo?{method:'DELETE'}:{method:'POST',body:JSON.stringify({expected_revision:selectedExperiment.context_revision??0})})
      applyExperiment(value);void loadProjects();reconfigure(value,selectedRunId)
      setStatus(undo?'Numbering undone: these wells have no sample name again.':'Samples numbered. Give them their names under Plate layout to see your conditions.')
    } catch(error) {
      setStatus(error instanceof Error?error.message:'Could not change the sample numbering.')
    } finally {setNumberingBusy(false)}
  }
  /** Changes, confirms or undoes the reading of one shared name as several cultures. */
  async function changeSplits(requests:{suffix:string;init:RequestInit}[],done:string,renames=true) {
    setNumberingBusy(true)
    try {
      for(const {suffix,init} of requests){
        const value=await apiFetch<Experiment>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/replicate-splits${suffix}`,init)
        if(!applyExperiment(value))return
        if(renames)reconfigure(value,selectedRunId)
      }
      if(!await loadVersions())return
      void loadProjects()
      setStatus(done)
    } catch(error) {
      setStatus(error instanceof Error?error.message:'Could not change the replicates.')
    } finally {setNumberingBusy(false)}
  }
  /** Saved results as they may be shown now: their p-values come and go with what is confirmed. */
  async function loadVersions():Promise<AnalysisResult[]|null> {
    const history=await apiFetch<{id:string;created_at:string;result:AnalysisResult}[]>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/analyses`)
    if(openExperiment.current!==activeExperimentId)return null
    setSelectedStatistics(null);setVersions(history)
    return coherentAnalyses(history.map(version=>version.result))
  }
  const savedDesign=selectedExperiment?.experiment_design??EMPTY_DESIGN
  /** Edits of the design are kept until the step is saved. */
  const draftDesign=(design:ExperimentDesign|null)=>setDesignDraft(design&&editedDesign(design,savedDesign))
  const answerReplicates=(answer:Answer)=>draftDesign(withAnswer(designDraft??savedDesign,savedDesign,answer))
  /** One click: how the plate was read and, with an answer, what replicates share. Only another test needs a new calculation. */
  async function confirmReplicates(runs:string[],answer?:Answer,recalculate=true) {
    if(!selectedExperiment)return
    const again=recalculate&&calculatesAgain(coherentAnalyses(versions.map(version=>version.result)),selectedExperiment.context_revision??0,answer)
    let value=selectedExperiment
    setNumberingBusy(true)
    try {
      const path=`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}`
      for(const run of runs)if(replicateSplits.some(split=>split.run_id===run&&!split.confirmed)){
        value=await apiFetch<Experiment>(`${path}/replicate-splits/confirm`,{method:'POST',body:JSON.stringify({run_id:run})})
        if(!applyExperiment(value))return
      }
      if(answer)value=await saveDesign({...(designDraft??savedDesign),design_type:answer,confirmed:true})
      if(again){
        const {errors}=await rebuildAnalyses()
        if(openExperiment.current===value.id)setStatus(errors.length?`Replicates confirmed. Not everything could be calculated again: ${errors[0].reason}`:`Replicates confirmed and calculated again: ${testOf(answer!)}.`)
        return
      }
      const shown=await loadVersions()
      void loadProjects()
      if(shown)setStatus(confirmationMessage(shown,value.context_revision??0,answer))
    } catch(error) {
      setStatus(error instanceof Error?error.message:'Could not confirm the replicates.')
    } finally {setNumberingBusy(false)}
  }
  const splitReplicates=(changes:SplitChange[])=>void changeSplits(changes.map(change=>({suffix:'',init:{method:'POST',body:JSON.stringify(change)}})),`Replicates changed.${versions.length?' Recalculate to apply them.':''}`)
  /** The scientist's answer for wells with only a late Ct: no-template controls, or the sample whose place they hold. */
  function answerLate(change:LayoutChange,answer:string) {
    setNumberingBusy(true)
    saveLayout(change).then(()=>setStatus(`Saved: ${answer}.`)).catch(error=>setStatus(error instanceof Error?error.message:'Could not save the answer.')).finally(()=>setNumberingBusy(false))
  }
  /** Records the experiment type; genes are the stability comparison, undefined keeps the saved choice. */
  async function saveAnalysisType(type:AnalysisType,genes?:string[]|null) {
    setTypeBusy(true)
    try {
      const stability_genes=genes===undefined?selectedExperiment?.analysis_type?.stability_genes??null:genes
      const value=await apiFetch<Experiment>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/analysis-type`,{method:'PUT',body:JSON.stringify({type,stability_genes})})
      applyExperiment(value);void loadProjects()
      if(genes===undefined){
        if(type==='reference_stability'&&(activeTab==='setup'||activeTab==='review'))setActiveTab('samples')
        setStatus(type==='reference_stability'?'Analysed as a reference-gene stability experiment: raw Ct per gene and condition, no fold change.':'Analysed as a gene expression experiment: set up normalization to calculate fold changes.')
      }
    } finally {setTypeBusy(false)}
  }
  const answerType=(type:AnalysisType)=>void saveAnalysisType(type).catch(error=>setStatus(error instanceof Error?error.message:'Could not save the experiment type.'))
  async function renameExperiment(name:string) {
    const value=await apiFetch<Experiment>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}`,{method:'PATCH',body:JSON.stringify({name})})
    applyExperiment(value)
    setProjects(current=>current.map(project=>project.id!==selectedProjectId?project:{...project,experiments:project.experiments.map(experiment=>experiment.id===value.id?{...experiment,name:value.name}:experiment)}))
    setStatus('Experiment renamed. The uploaded file name is kept as provenance.')
  }
  async function saveDesign(design:ExperimentDesign) {
    const value=await apiFetch<Experiment>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/design`,{method:'PATCH',body:JSON.stringify(design)})
    void loadProjects()
    if(applyExperiment(value))setDesignDraft(null)
    return value
  }
  async function saveQuality(change:QualityChange) {
    const before=selectedExperiment?.context_revision
    const value=await apiFetch<Experiment>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/quality-review`,{method:'PATCH',body:JSON.stringify(change)})
    // Excluding wells renames nothing, so what was set up for other runs and is not saved yet still applies.
    setupDrafts.current=Object.fromEntries(Object.entries(setupDrafts.current).map(([key,draft])=>[key,(JSON.parse(key) as string[])[0]===value.id&&draft.context_revision===before?{...draft,context_revision:value.context_revision}:draft]))
    applyExperiment(value);void loadProjects()
  }
  async function saveExclusions({exclusions,note,message}:ExclusionChange) {
    await saveQuality({measurement_exclusions:exclusions,note})
    setStatus(`${message}${versions.length?' Recalculate to apply this to your results.':''}`)
  }
  async function previewQuality(run_id:string,target_assay:string,measurement_exclusions:Record<string,string>) {
    return apiFetch<ExclusionPreview>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/preview-well-exclusions`,{method:'POST',body:JSON.stringify({run_id,target_assay,measurement_exclusions})})
  }
  /** One recalculation at a time: a second request waits for the one that is running. */
  function rebuildAnalyses() {
    const id=activeExperimentId
    if(rebuilding.current?.id!==id)rebuilding.current={id,result:recalculate().finally(()=>{if(rebuilding.current?.id===id)rebuilding.current=null})}
    return rebuilding.current.result
  }
  async function recalculate() {
    const path=`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}`
    const result=await apiFetch<{errors:{run_id?:string;target_assay?:string;reason:string}[];runs_rebuilt:number}>(`${path}/rebuild`,{method:'POST'})
    const value=await apiFetch<Experiment>(path)
    const history=await apiFetch<{id:string;created_at:string;result:AnalysisResult}[]>(`${path}/analyses`)
    void loadProjects()
    if(!applyExperiment(value))return result
    setHistoricalEntry(null);setVersions(history);setSelectedStatistics(null)
    if(!draftDirty){const saved=history.find(v=>v.result.run_id===selectedRunId)?.result;if(saved)setSampleGroups(saved.sample_groups??{})}
    setStatus(`Recalculated ${result.runs_rebuilt} run(s).`)
    return result
  }

  async function runAnalysis() {
    if (!selectedProjectId || !activeExperimentId || !selectedRun) {
      setStatus('Select an experiment and run before calculating.')
      return
    }
    if (setupIssues.length) {
      setStatus(`Cannot calculate: ${setupIssues.join(' ')}`)
      return
    }
    setBusy(true)
    setAnalysisError('')
    try {
      const candidates = assayOptions.filter(assay => !analysisConfig.referenceAssays.includes(assay))
      // Save the selected target last so it remains the latest single-analysis snapshot.
      const targets = [...candidates.filter(a => a !== analysisConfig.targetAssay), ...candidates.filter(a => a === analysisConfig.targetAssay)]
      const payload = {
        target_assay: analysisConfig.targetAssay, target_assays: targets,
        reference_assays: analysisConfig.referenceAssays, baseline_samples: baselineSamples, comparison_controls: activeControls,
        sample_groups: sampleGroups, excluded_samples: Object.keys(excludedSamples),
        technical_control_samples: technicalSamples, exclusion_reasons: excludedSamples,
        hit_threshold: hitThreshold, run_id: selectedRun.id, sample_metadata: sampleMetadata, instance_metadata:sampleInstances, excluded_measurements:selectedExperiment?.measurement_exclusions, experiment_design:selectedExperiment?.experiment_design,
      }
      let result: AnalysisResult
      let completed = 1
      if (analyseAll) {
        const batch = await apiFetch<{results: AnalysisResult[]; errors: {target_assay: string; reason: string}[]}>(
          `/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/analyze-batch`, {method: 'POST', body: JSON.stringify(payload)})
        result = batch.results[batch.results.length - 1]
        completed = batch.results.length
      } else {
        result = await apiFetch<AnalysisResult>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/analyze`, {method: 'POST', body: JSON.stringify(payload)})
      }
      setSetupEdited(false)
      delete setupDrafts.current[JSON.stringify([activeExperimentId,selectedRun.id])]
      setActiveTab('dashboard')
      setSelectedStatistics(result)
      shouldScrollToResults.current = true
      setDetail((current) => (current ? { ...current, analysis_result: result } : current))
      setHistoricalEntry(null)
      setStatus(`Expression saved: ${completed} target gene(s) in ${selectedRun.name}.`)
      try {
        setVersions(await apiFetch(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/analyses`))
        void loadProjects()
      } catch {
        setStatus('Expression saved. Analysis history could not refresh; reload to retry history.')
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Analysis failed'
      setAnalysisError(message)
      setStatus(message)
    } finally {
      setBusy(false)
    }
  }

  function selectRun(runId: string) {
    if (runId === selectedRunId) return
    if(selectedExperiment&&selectedRunId&&setupEdited)setupDrafts.current[JSON.stringify([selectedExperiment.id,selectedRunId])]=setupDraft()
    if (selectedExperiment) configureRun(selectedExperiment, runId, versions)
  }

  function editSetup(change: () => void) {
    setSetupEdited(true)
    setAnalysisError('')
    change()
  }
  function openSetupStep(step:string) {
    setActiveTab(step)
    requestAnimationFrame(()=>document.querySelector('.setup-flow')?.scrollIntoView({behavior:'smooth',block:'start'}))
  }
  async function continueComparisons() {
    if(comparisonIssues.length)throw new Error(comparisonIssues.join(' '))
    const revision=designDraft?(await saveDesign(designDraft)).context_revision:selectedExperiment?.context_revision
    // A changed answer takes the p-values away, or gives them another reason to wait.
    if(designDraft)await loadVersions()
    const value=await apiFetch<Experiment>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/analysis-setup`,{method:'PUT',body:JSON.stringify({
      target_assay:analysisConfig.targetAssay,reference_assays:analysisConfig.referenceAssays,baseline_samples:baselineSamples,comparison_controls:activeControls,
      run_id:selectedRunId,sample_groups:sampleGroups,excluded_samples:Object.keys(excludedSamples),exclusion_reasons:excludedSamples,
      technical_control_samples:technicalSamples,hit_threshold:hitThreshold,analyse_all:analyseAll,context_revision:revision,
    })})
    applyExperiment(value)
    const draft=value.analysis_setup_drafts?.[selectedRunId]
    if(draft)setupDrafts.current[JSON.stringify([activeExperimentId,selectedRunId])]=draft
    openSetupStep('review')
  }

  const conditions = selectedExperiment&&selectedRun ? conditionRows(setupSamples(selectedExperiment,sampleInstances).filter(row=>row.run===selectedRunId&&row.name!==UNASSIGNED_SAMPLE&&!technicalSamples.includes(row.name)&&!Object.hasOwn(excludedSamples,row.name)),sampleGroups) : []
  const activeControls = currentControls(comparisonControls,conditions)
  const baselineSamples = allControls(activeControls)
  const replicateSplits = selectedExperiment?.replicate_splits ?? []
  const splitSuggestions = selectedExperiment?.split_suggestions ?? []
  const setupIssues: string[] = backendIssue ? [backendIssue] : []
  const runLayoutBlock = layoutChecks.find(check => check.blocking && check.run_id === selectedRunId)
  if (runLayoutBlock) setupIssues.push(`Finish the plate layout first. ${runLayoutBlock.message}`)
  if (layoutDirty) setupIssues.push('Save or discard the plate layout changes.')
  if (selectedRun && !runLayoutBlock && !assayOptions.length) setupIssues.push('No gene has a named sample in this run yet. Name the samples under Plate layout.')
  if(mappingDirty)setupIssues.push('Save your sample assignments in Check samples before continuing.')
  if (!selectedRun) setupIssues.push('Select an instrument run.')
  if (!analyseAll && !analysisConfig.targetAssay) setupIssues.push('Select a target gene.')
  if (analyseAll && assayOptions.every(a => analysisConfig.referenceAssays.includes(a))) setupIssues.push('Leave at least one gene outside the references.')
  if (!analysisConfig.referenceAssays.length) setupIssues.push('Choose at least one reference gene.')
  setupIssues.push(...controlIssues(activeControls,conditions))
  if (!analyseAll && analysisConfig.referenceAssays.includes(analysisConfig.targetAssay)) setupIssues.push('Target and reference genes must be different.')
  if (!Number.isFinite(hitThreshold) || hitThreshold <= 0) setupIssues.push('Enter a positive fold-change threshold.')
  const comparisonIssues=[...setupIssues]
  if(designDraft)setupIssues.push('Your changes in Choose comparisons are not saved yet: go back one step and choose Save and go to step 3.')

  const lastResult=(run:string)=>versions.find(v=>v.result.run_id===run)?.result
  const savedSetup=lastResult(selectedRunId)
  // The open run as it is being edited; every other run as it was last left, in this session or on disk.
  const setupFor=(run:string):RunSetup=>{
    if(!selectedExperiment||run===selectedRunId)return {references:stability?[]:analysisConfig.referenceAssays,controlOf:stability?{}:controlsBySample(conditions,activeControls),chosen:!stability&&Boolean(setupEdited||savedSetup),excluded:Object.keys(excludedSamples),stability}
    const memory=setupDrafts.current[JSON.stringify([selectedExperiment.id,run])]
    return savedRunSetup(selectedExperiment,sampleInstances,run,lastResult(run),memory?.context_revision===selectedExperiment.context_revision?memory:undefined)
  }
  const sorted=(values:string[])=>JSON.stringify([...values].sort())
  const groups=(value:Record<string,string>)=>JSON.stringify(Object.entries(value).filter(([name,label])=>label.trim()&&!technicalSamples.includes(name)&&!Object.hasOwn(excludedSamples,name)).sort(([a],[b])=>a.localeCompare(b)))
  const draftDirty=Boolean(designDraft||mappingDirty||layoutDirty||setupEdited||(savedSetup&&savedSetup.context_revision===selectedExperiment?.context_revision&&(sorted(analysisConfig.referenceAssays)!==sorted(savedSetup.reference_assays)||(savedSetup.comparison_controls&&Object.keys(savedSetup.comparison_controls).length?!sameControls(activeControls,savedSetup.comparison_controls):sorted(baselineSamples)!==sorted(savedSetup.baseline_samples??[]))||sorted(technicalSamples)!==sorted(savedSetup.technical_control_samples??[])||sorted(Object.keys(excludedSamples))!==sorted(savedSetup.excluded_samples??[])||hitThreshold!==(savedSetup.hit_threshold??1.5)||groups(sampleGroups)!==groups(savedSetup.sample_groups??{}))))
  const analysisResult = historicalResult ?? (
    selectedExperiment && selectedRun && Array.isArray(selectedExperiment.analysis_result?.samples) && selectedExperiment.analysis_result?.run_id === selectedRun.id
      ? selectedExperiment.analysis_result
      : null)
  const exportPath =
    selectedProjectId && activeExperimentId
      ? `/api/projects/${selectedProjectId}/experiments/${activeExperimentId}`
      : ''
  const loaded = Boolean(selectedExperiment && detail?.id === activeExperimentId)
  const runName = (id: string) => runs.find(run => run.id === id)?.name ?? id
  // How the plate was read. On the result pages these are lines in "things to check"; elsewhere they are shown in full.
  const plateChecks: PlateChecks = {
    splits: replicateSplits, suggestions: splitSuggestions, layouts: selectedExperiment?.auto_layouts ?? [], records: selectedExperiment?.raw_records ?? [],
    busy: numberingBusy || mappingDirty, runName, onSplit: splitReplicates,
    onConfirm: (runs, answer) => void confirmReplicates(runs,answer),
    onUndo: run => void changeSplits([{suffix:`?run_id=${encodeURIComponent(run)}`,init:{method:'DELETE'}}],'Split undone: each condition is one name on all its wells again.'),
    onLayout: () => setActiveTab('layout'), onUndoNumbering: () => void changeNumbering(true), onAnswer: answerLate,
  }
  const onResults = activeTab === 'dashboard' || activeTab === 'genes'
  const hasResults = versions.length > 0 || Boolean(analysisResult)
  // While a saved calculation from History is on screen, the Excel file holds that calculation.
  const shownCalculation = historicalEntry ? {key: calculationKey(historicalEntry), savedAt: historicalEntry.created_at} : undefined

  return (
    <div className={`app-shell ${uploadOpen?'upload-open':''}`}>
      <div className="workspace-rail" inert={uploadOpen}>
        <a className="workspace-brand" href="#experiments" onClick={event=>{event.preventDefault();showPage('library')}}><Logo/><span>qPCR Workbench</span></a>
        <button className={page==='library'?'rail-link active':'rail-link'} onClick={()=>showPage('library')}>Experiments</button>
        <button className={page==='genes'?'rail-link active':'rail-link'} onClick={()=>showPage('genes')}>Gene explorer</button>
        <button className="rail-upload" onClick={openUpload}>+ Upload results</button>
      </div>
      {uploadOpen&&<div className="upload-backdrop" onClick={()=>{if(!importing)setUploadOpen(false)}}/>}
      <UploadPanel open={uploadOpen} importing={importing} dragging={fileDragOver} projects={projects} destination={uploadDestination} onDestination={setUploadDestination}
        projectName={projectName} onProjectName={setProjectName} label={uploadName} onLabel={setUploadName}
        files={uploadFiles} onFiles={addUploadFiles} onRemove={key=>setUploadFiles(current=>current.filter(file=>fileKey(file)!==key))}
        mode={uploadMode} onMode={setUploadMode} failures={uploadFailures}
        fileInput={fileInput} status={status} onClose={()=>setUploadOpen(false)} onImport={()=>void addExperiment()}/>
      {fileDragOver&&!uploadOpen&&<div className="file-drop-overlay" aria-hidden="true"><p><strong>Drop to upload results</strong><span>Several files at once are fine: you choose next whether they are separate experiments or plates of one.</span></p></div>}

      <main className="main-panel" inert={uploadOpen}>
        {page!=='experiment'&&backendIssue&&<p className="analysis-error" role="alert">{backendIssue}</p>}
        {/* Always mounted, so screen readers announce the notice when it appears. */}
        <div className="library-notice" role="status" aria-live="polite">{page==='library'&&libraryNotice&&<div className="status-bar"><span>{libraryNotice}</span><button className="icon-button" aria-label="Dismiss update" onClick={()=>setLibraryNotice('')}>×</button></div>}</div>
        {page==='library'&&<ExperimentLibrary projects={projects} loading={libraryLoading} error={libraryError} onRetry={()=>{void loadProjects();void checkBackend()}} onUpload={openUpload} onOpen={(project,experiment)=>{setStatus('');if(experiment!==activeExperimentId)setVersions([]);setSelectedProjectId(project);setSelectedExperimentId(experiment);setHistoricalEntry(null);setPage('experiment');setActiveTab('dashboard')}}/>}
        {page==='genes'&&<GeneExplorer projects={projects} loading={libraryLoading} onOpen={(project,experiment)=>{setStatus('');if(experiment!==activeExperimentId)setVersions([]);setSelectedProjectId(project);setSelectedExperimentId(experiment);setHistoricalEntry(null);setPage('experiment');setActiveTab('dashboard')}}/>}
        <div className="experiment-workspace" hidden={page!=='experiment'}>
        <nav className="breadcrumb" aria-label="Breadcrumb"><button className="back-library" onClick={()=>showPage('library')}>← All experiments</button><span>{selectedProject?.name ?? 'qPCR results'}</span></nav>
        <header className="topbar">
          <div>
            {selectedExperiment?<ExperimentTitle key={`title:${selectedExperiment.id}`} name={withoutExtension(selectedExperiment.name)} onRename={renameExperiment}/>:<h2>Import your qPCR results</h2>}
            {selectedExperiment&&<ExperimentSummary experiment={selectedExperiment}/>}
          </div>
          {selectedExperiment&&<div className="experiment-header-actions">
            <details className="experiment-details"><summary>Details</summary><div className="experiment-details-body">
              <h3>Experiment details</h3>
              <p className="helper-text">{selectedExperiment.parsed_summary?.record_count??0} original measurements</p>
              <h4>Source {experimentFiles(selectedExperiment).length>1?'files':'file'}</h4>
              <ul className="experiment-sources">{experimentFiles(selectedExperiment).map(file=><li key={file}>{file}</li>)}</ul>
              <ExperimentHighlights experiment={selectedExperiment}/>
              {loaded&&<AddPlatesPanel key={`plates:${selectedExperiment.id}`} runs={runs} onAdd={addPlates}/>}
            </div></details>
            {loaded&&hasResults&&!stability&&!inSetup&&<ExcelDownload key={`${selectedExperiment.id}:${shownCalculation?.key??''}`} path={`${API_ROOT}${exportPath}`} experiment={selectedExperiment.name} calculation={shownCalculation} label="Download Excel"
              title={`One file with every gene${shownCalculation?' of the saved calculation you are viewing':''}: a summary, each culture with its formulas, and the settings`}/>}
            <button className="setup-toggle quiet-button" disabled={inSetup&&(mappingDirty||layoutDirty||Boolean(designDraft))} title={inSetup&&(mappingDirty||layoutDirty||designDraft)?'Save this step or discard your unsaved edits first.':undefined} onClick={()=>setActiveTab(inSetup?'dashboard':'samples')}>{inSetup?'Back to results':'Set up analysis'}</button>
          </div>}
        </header>
        {status&&<div className="status-bar" role="status" aria-live="polite"><span>{status}</span><button className="icon-button" aria-label="Dismiss update" onClick={()=>setStatus('')}>×</button></div>}
        {backendIssue && <p className="analysis-error" role="alert">{backendIssue}</p>}
        {selectedExperiment&&!loaded&&<p role="status">Loading experiment…</p>}
        {!inSetup&&<nav className="view-tabs" aria-label="Result views">
          {RESULT_TABS.map(([tab,label]) => <button key={tab} aria-pressed={activeTab === tab} onClick={() => setActiveTab(tab)}>{label}</button>)}
        </nav>}
        {loaded&&!inSetup&&<ExperimentTypeQuestion state={analysisType} busy={typeBusy} onAnswer={answerType}/>}
        {loaded&&!inSetup&&<NumberSamplesStep previewed={stability&&onResults} suggestions={layoutSuggestions} problem={selectedExperiment?.numbering_problem??null} busy={numberingBusy} onNumber={()=>void changeNumbering(false)} onLayout={()=>setActiveTab('layout')}/>}
        {loaded&&!inSetup&&!onResults&&<NumberedSamplesNotice layouts={plateChecks.layouts} busy={numberingBusy} onRename={plateChecks.onLayout} onUndo={plateChecks.onUndoNumbering} onAnswer={answerLate}/>}
        {loaded&&(!inSetup&&!onResults||activeTab==='samples')&&<ReplicateSplits {...plateChecks}/>}
        {loaded&&!inSetup&&layoutNeeded&&!layoutSuggestions.length&&!splitSuggestions.length&&<section className="next-step"><div><p className="eyebrow">Next step</p><h3>Name the samples on the plate</h3><p>The instrument export does not say which sample is in which well: {layoutChecks.find(check=>check.blocking)?.message??layoutChecks[0]?.message} Fill the wells from a list, paste your plate layout from Excel, or name selected wells.</p></div><button onClick={()=>setActiveTab('layout')}>Set up plate layout</button></section>}
        {loaded&&!inSetup&&activeTab!=='genes'&&!hasResults&&!layoutNeeded&&!stability&&!typeQuestion&&<section className="next-step"><div><p className="eyebrow">Next step</p><h3>Set up normalized expression</h3><p>Raw Ct values are imported, but fold changes have not been calculated in this workspace. Check the sample conditions and time points, then choose reference genes and comparison controls. Calculate each run separately.</p></div><button onClick={()=>setActiveTab('samples')}>Start setup</button></section>}
        {selectedExperiment && loaded && <div hidden={activeTab !== 'dashboard'&&activeTab !== 'genes'}>
          <Dashboard allGenes={activeTab==='genes'} plateChecks={plateChecks} key={selectedExperiment.id} experiment={selectedExperiment} versions={versions} currentResult={analysisResult}
            referenceAssays={analysisConfig.referenceAssays} annotations={sampleInstances} onQuality={saveQuality} onPreview={previewQuality} onRebuild={rebuildAnalyses} draftDirty={draftDirty}
            onSetup={run=>{if(run)selectRun(run);setActiveTab('samples')}} onSamples={()=>setActiveTab('samples')} onLayout={()=>setActiveTab('layout')} onStabilityGenes={genes=>saveAnalysisType('reference_stability',genes)} snapshot={historicalResult} onClearSnapshot={()=>setHistoricalEntry(null)} onStatistics={result=>{setSelectedStatistics(result);setActiveTab('statistics')}} />
        </div>}
        {selectedExperiment&&loaded&&activeTab==='plate'&&<PlateCheck key={selectedExperiment.id} experiment={selectedExperiment} annotations={sampleInstances} initialRun={selectedRunId} setupFor={setupFor} onLayout={()=>setActiveTab('layout')} onSamples={()=>setActiveTab('samples')}/>}
        {activeTab === 'statistics' && <StatisticsView analyses={[...(analysisResult?[analysisResult]:[]),...versions.map(v=>v.result)]} runs={runs} selected={selectedStatistics??analysisResult} onSelect={setSelectedStatistics} currentRevision={selectedExperiment?.context_revision??0}/>}
        {activeTab === 'history' && <HistoryPanel experiment={selectedExperiment?.name??''} versions={versions} runs={runs} exportPath={`${API_ROOT}${exportPath}`}
          latestCsv={analysisResult&&!historicalResult?{href:`${API_ROOT}${exportPath}/export.csv`,label:`Latest result CSV · ${analysisResult.target_assay}`}:undefined}
          onOpen={entry=>{selectRun(entry.result.run_id);setHistoricalEntry(entry);setActiveTab('dashboard')}}/>}
        {selectedExperiment && loaded && inSetup && <section className="setup-flow" aria-label="Set up analysis">
          <ol className="stepper">{setupSteps.map(([step,label],index)=><li key={step}><button aria-label={label} aria-current={activeTab===step||activeTab==='layout'&&step==='samples'?'step':undefined} disabled={index>setupIndex||layoutDirty||mappingDirty&&step!=='samples'||Boolean(designDraft)&&step!=='setup'} title={index>setupIndex?`Opens when you save step ${index}, with the button at the bottom of the page.`:undefined} onClick={()=>openSetupStep(step)}><span aria-hidden="true">{index+1}</span>{label}</button></li>)}</ol>
          {activeTab==='layout'&&<div className="setup-step">
            <h3>Check plate assignments</h3>
            <PlateLayoutPanel key={selectedExperiment.id} experiment={selectedExperiment} annotations={sampleInstances} initialRun={selectedRunId} onSave={saveLayout} onDirty={setLayoutDirty}/>
            <div className="setup-nav"><button disabled={layoutDirty} title={layoutDirty?'Save or discard the layout changes first.':undefined} onClick={()=>openSetupStep('samples')}>Return to sample check</button></div>
          </div>}
          <div hidden={activeTab!=='samples'} className="samples-workspace setup-step">
            {typeQuestion&&<ExperimentTypeQuestion state={analysisType} busy={typeBusy} onAnswer={answerType}/>}
            <SampleMappingPanel key={selectedExperiment.id} experiment={selectedExperiment} annotations={sampleInstances} onSave={saveAnnotations} onDirty={setMappingDirty} onExclude={saveExclusions}
              layoutIssue={layoutNeeded?layoutChecks.find(check=>check.blocking)?.message??'Check the plate assignments before continuing.':undefined}
              onLayout={()=>openSetupStep('layout')} onContinue={()=>openSetupStep(stability?'review':'setup')}
              setupFor={setupFor} nextStep={stability?'Step 2 is a short review of the stability analysis.':'In step 2 you choose what each condition is compared with.'}>
            <details className="setup-advanced experiment-setup-options"><summary>Experiment settings &amp; plate assignments</summary>
              <ExperimentTypeChoice state={analysisType} busy={typeBusy} onChange={answerType}/>
              <p>Plate assignments are read from your file. Open the editor to check or correct them.</p><button className="quiet-button" disabled={mappingDirty} onClick={()=>openSetupStep('layout')}>View or correct plate assignments</button>
            </details>
            </SampleMappingPanel>
          </div>
          {(activeTab==='setup'||activeTab==='review')&&!stability&&<NormalizationStep mode={activeTab==='review'?'review':'comparisons'} experiment={selectedExperiment} runs={runs} selectedRunId={selectedRunId} onSelectRun={selectRun}
            assayOptions={assayOptions} sampleOptions={sampleOptions} analyseAll={analyseAll} onAnalyseAll={value=>editSetup(()=>setAnalyseAll(value))} config={analysisConfig}
            onTarget={target=>editSetup(()=>setAnalysisConfig(current=>({...current,targetAssay:target,referenceAssays:current.referenceAssays.filter(a=>a!==target)})))}
            onReference={(assay,checked)=>editSetup(()=>setAnalysisConfig(current=>({...current,referenceAssays:checked?[...current.referenceAssays,assay]:current.referenceAssays.filter(a=>a!==assay)})))}
            conditions={conditions} controls={activeControls} onControls={controls=>editSetup(()=>setComparisonControls(controls))}
            technicalSamples={technicalSamples} sampleGroups={sampleGroups} excludedSamples={excludedSamples}
            exclusionsToCheck={exclusionsToCheck} onExclusion={(sample,reason)=>editSetup(()=>{setExclusionsToCheck([]);setExcludedSamples(current=>{const {[sample]:_previous,...rest}=current;return reason.trim()?{...rest,[sample]:reason}:rest})})}
            onExcludeWells={saveExclusions}
            hitThreshold={hitThreshold} onThreshold={value=>editSetup(()=>setHitThreshold(value))}
            openReading={readingSummary(replicateSplits.filter(split=>split.run_id===selectedRunId&&!split.confirmed))} onAnswer={answerReplicates} onConfirmReplicates={answer=>void confirmReplicates([selectedRunId],answer,false)}
            issues={setupIssues} continueIssues={comparisonIssues} analysisError={analysisError} busy={busy} confirming={numberingBusy} onCalculate={()=>void runAnalysis()} draftDirty={draftDirty}
            onRestore={async()=>{const value=await apiFetch<Experiment>(`/api/projects/${selectedProjectId}/experiments/${activeExperimentId}/analysis-setup?run_id=${encodeURIComponent(selectedRunId)}`,{method:'DELETE'});applyExperiment(value);setDesignDraft(null);configureRun(value,selectedRunId,versions,true)}} onBack={()=>openSetupStep(activeTab==='review'?'setup':'samples')} onContinue={continueComparisons}
            design={designDraft??selectedExperiment.experiment_design} designEditor={<DesignPanel value={selectedExperiment.experiment_design} draft={designDraft} onDraftChange={draftDesign}/>}/>}
          {activeTab==='review'&&stability&&<section className="setup-review setup-step"><div className="setup-section-heading"><div><h3>Review your reference-gene experiment</h3><p>Compare the raw Ct and stability of the candidate reference genes across your sample groups. No fold-change normalization is used.</p></div></div><p>{sampleOptions.filter(sample=>!technicalSamples.includes(sample)).length} samples · {assayOptions.length} candidate genes in the selected run.</p><p>QC / no-template controls remain available for quality review.</p><footer className="setup-footer"><button className="text-button" onClick={()=>openSetupStep('samples')}>Back</button><button onClick={()=>setActiveTab('dashboard')}>Show stability results</button></footer></section>}
        </section>}
        </div>
      </main>
    </div>
  )
}

export default App
