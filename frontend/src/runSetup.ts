/** What is chosen for one run: its reference genes, the controls of each culture, and whether that was a choice at all. */
import type {AnalysisResult,Experiment,SampleMetadata} from './types'
import {carriedExclusions,controlsNow,currentGroups,followControls,sampleWells} from './carryOver'
import {conditionRows,controlSets,fillControls,type ComparisonControls,type ConditionRow} from './comparisonControls'
import {analysisGroup} from './plotData'
import {suggestReferences} from './referenceGenes'
import {UNASSIGNED} from './sampleNumbering'
import {readSetupDraft,setupSamples,suggestedBaselineSamples,type AnalysisSetupDraft,type SetupSample} from './setupSamples'
import type {NoticeContext} from './wellSignal'

/** `chosen` is false while the controls are only suggested from the names. `controlOf`: culture -> its control cultures. */
export type RunSetup={references:string[];controlOf:Record<string,string[]>;chosen:boolean;excluded:string[];stability:boolean}

export const controlsBySample=(conditions:ConditionRow[],controls:ComparisonControls):Record<string,string[]>=>
 Object.fromEntries(conditions.filter(row=>controls[row.condition]?.length).flatMap(row=>row.samples.map(name=>[name,controls[row.condition]])))

/** The other way round, for conditions that may be grouped or named differently than when the controls were chosen. */
export const controlsByCondition=(conditions:ConditionRow[],controlOf:Record<string,string[]>):ComparisonControls=>
 Object.fromEntries(conditions.flatMap(row=>{const known=row.samples.find(name=>controlOf[name]?.length);return known?[[row.condition,controlOf[known]]]:[]}))

export const noticeContext=({references,controlOf,stability}:RunSetup):NoticeContext=>({references,controls:controlSets(Object.values(controlOf)),stability})

type Saved=AnalysisResult|undefined
type Draft=AnalysisSetupDraft|null
function savedControls(wells:Record<string,string[]>,saved:Saved,draft:Draft,rows:SetupSample[],groups:Record<string,string>):ComparisonControls {
 const suggested=fillControls(rows,groups,suggestedBaselineSamples(rows))
 if(draft)return Object.keys(draft.comparisonControls??{}).length?draft.comparisonControls!:fillControls(rows,groups,draft.baselineSamples,true)
 if(!saved)return suggested
 const analysed=Object.fromEntries(rows.map(row=>[row.name,groups[row.name]]))
 const before={controls:saved.comparison_controls??{},groups:saved.sample_groups??{},wells:saved.sample_wells??{}}
 if(Object.keys(before.controls).length)return controlsNow(before,analysed,wells,suggested)
 const shared=saved.baseline_samples??(saved.baseline_sample?[saved.baseline_sample]:[])
 return shared.length?fillControls(rows,groups,followControls(shared,before,analysed,wells),true):suggested
}

/** The setup of a run that is not open: its saved draft, else its last result, else what the names suggest. */
export function savedRunSetup(experiment:Experiment,annotations:Record<string,SampleMetadata>,run:string,saved:Saved,draft:Draft=readSetupDraft(experiment,run)):RunSetup {
 const stability=experiment.analysis_type?.type==='reference_stability'
 const records=(experiment.raw_records??[]).filter(record=>record.run_id===run),wells=sampleWells(records,run)
 const named=setupSamples({...experiment,raw_records:records},annotations).filter(row=>row.name!==UNASSIGNED&&row.metadata.role!=='technical_control')
 const exclusions=draft?draft.excludedSamples:carriedExclusions(saved?.exclusion_reasons??{},saved?.sample_wells??{},wells).exclusions
 const excluded=named.map(row=>row.name).filter(name=>Object.hasOwn(exclusions,name)),chosen=!stability&&Boolean(draft||saved)
 if(stability)return {references:[],controlOf:{},chosen,excluded,stability}
 const rows=named.filter(row=>!excluded.includes(row.name)),groups=currentGroups(saved??null,annotations,run,Object.fromEntries(rows.map(row=>[row.name,analysisGroup(row.metadata)])))
 const genes=[...new Set(named.flatMap(row=>row.records.map(record=>record.assay)))].sort()
 return {references:draft?.analysisConfig.referenceAssays??saved?.reference_assays??suggestReferences(genes),
  controlOf:controlsBySample(conditionRows(rows,groups),savedControls(wells,saved,draft,rows,groups)),chosen,excluded,stability}
}
