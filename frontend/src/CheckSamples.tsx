import {useMemo,useState} from 'react'
import type {Experiment,Run,SampleMetadata} from './types'
import {checkConditions,onPlace,placeWith,platePlaces,type CheckCondition,type Culture,type PlatePlace} from './checkSamples'
import {CheckSamplesPlate} from './CheckSamplesPlate'
import {CheckSamplesTable,type ConditionEdits} from './CheckSamplesTable'
import {designSentence} from './cultureOverview'
import {ExcludePanel} from './ExcludePanel'
import {ExcludedWells} from './ExcludedWells'
import {NO_CT,canPick,emptyWells,excludeWells,type ExclusionChange,type Exclusions} from './excludedWells'
import {experimentFills} from './experimentFills'
import {GeneNotices} from './GeneNotices'
import {sampleCards,wellRows,type WellRow} from './plateCheck'
import {noticeContext,type RunSetup} from './runSetup'
import {wellRanges} from './replicateReading'
import type {SetupGroup} from './setupSamples'
import {sampleKey} from './plotData'
import {usePresentation} from './usePresentation'
import {DotLegend,MeanCt,WellCount} from './WellDots'
import {geneColumns,geneCoverage,geneNotices} from './wellSignal'
import './checkSamples.css'
import './excludeWells.css'

const NOTHING:Exclusions={}
/** More genes than this and the table no longer fits beside the plate. */
const GENES_SHOWN=5
/** `run`: the run to show, or 'all'. `onLayout` is left out while there are edits that opening the layout would lose. */
type Props=ConditionEdits&{experiment:Experiment;annotations:Record<string,SampleMetadata>;run:string;groups:SetupGroup[];prefix:string;setupFor:(run:string)=>RunSetup;onLayout?:()=>void;onExclude:(change:ExclusionChange)=>Promise<void>}

type Gene=Culture['card']['genes'][number]
/** Nothing can be picked when the instrument left out every well: the message about that gene offers the choice. */
const actionOf=(gene:Gene)=>gene.wells.every(well=>well.omitted)?null:gene.wells.every(well=>well.excluded)?'Include':'Exclude'
function CultureDetail({culture,onExclude}:{culture:Culture;onExclude:(gene:Gene)=>void}) {
 return <article className="culture-detail" style={{borderTopColor:culture.fill}} aria-label={`Wells of ${culture.name}`}><h5>{culture.name}</h5><p>{culture.card.sample}</p>
  <table><tbody>{culture.card.genes.map(gene=><tr key={`${gene.assay}:${gene.plate??''}`}><th scope="row">{gene.assay}</th><td>{wellRanges(gene.wells.map(well=>well.well))}{gene.plate&&<small> {gene.plate}</small>}</td><td><MeanCt gene={gene}/></td><td><WellCount gene={gene}/></td><td>{actionOf(gene)?<button type="button" className="text-button" aria-label={`${actionOf(gene)} wells of ${gene.assay} in ${culture.name}${gene.plate?` on ${gene.plate}`:''}`} onClick={()=>onExclude(gene)}>{actionOf(gene)}…</button>:<small>left out by the instrument</small>}</td></tr>)}</tbody></table></article>
}

const severalGenes=(rows:WellRow[])=>new Set(rows.map(row=>`${row.well}:${row.assay}`)).size>new Set(rows.map(row=>row.well)).size
type PanelProps={run:Run|undefined;rows:WellRow[];places:PlatePlace[];open:string|null;onOpen:(place:string)=>void;cultures:Map<string,Culture>;selected:string|null;gene:string|null;onSelect:(key:string)=>void;onGene:(gene:string|null)=>void;exclusions:Saving}
/** The plate beside the table, with the wells of the selected culture or gene marked. Wells are excluded here as well. */
function PlatePanel({run,rows,places,open,onOpen,cultures,selected,gene,onSelect,onGene,exclusions}:PanelProps) {
 // The wells picked on one plate; null while no wells are being excluded.
 const [picks,setPicks]=useState<{place:string;wells:string[]}|null>(null)
 const place=places.find(value=>value.key===open)??places[0],here=onPlace(rows,place),culture=selected?cultures.get(selected):undefined
 if(!place)return null
 // A highlighted gene limits what can be picked: a well may hold several genes.
 const {saved,busy,save}=exclusions,choices=here.filter(row=>canPick(row,saved)&&(!gene||row.assay===gene)),pickable=new Set(choices.map(row=>row.well))
 const picked=picks?.place===place.key?picks.wells.filter(well=>pickable.has(well)):[]
 const pick=(wells:string[])=>setPicks({place:place.key,wells})
 // The wells of a culture can lie on another plate than the one shown: that plate is opened with them.
 const exclude=(gene:Gene)=>{
  const target=places.find(value=>value.plate===gene.plate)??place
  if(severalGenes(onPlace(rows,target)))onGene(gene.assay)
  onOpen(target.key);setPicks({place:target.key,wells:gene.wells.map(({well})=>well)})
 }
 return <aside className="check-samples-plate" aria-label="Wells on the qPCR plate">
  <div className="plate-heading"><h4>Where these wells are on the qPCR plate</h4>{!picks&&<button type="button" className="quiet-button" onClick={()=>pick([])}>Exclude wells</button>}</div>
  {places.length>1&&<label className="inline-select">Plate<select aria-label="Plate shown beside the samples" value={place.key} onChange={event=>onOpen(event.target.value)}>{places.map(value=><option key={value.key} value={value.key}>{value.label}</option>)}</select></label>}
  {picks&&<ExcludePanel key={place.key} rows={choices.filter(row=>picked.includes(row.well))} saved={saved} busy={busy} onSave={change=>void save(change).then(done=>{if(done)setPicks(null)})} onClose={()=>setPicks(null)}/>}
  <CheckSamplesPlate picking={picks?{picked,pickable,onPick:pick}:undefined} name={place.label} plateSize={place.plate?run?.plates?.find(value=>value.name===place.plate)?.plate_size:run?.plate_size} rows={here} cultures={cultures} selected={selected} gene={gene} onSelect={onSelect}/>
  <DotLegend controls={here.some(row=>row.role==='control')} selected={picks?'a well you chose':culture&&'the culture you selected'}/>
  {!gene&&severalGenes(here)&&<p className="map-hint">A well with several genes is filled when at least one of them gave a Ct.</p>}
  {gene&&<p className="map-hint">Only the wells of {gene} are highlighted. <button type="button" className="text-button" onClick={()=>onGene(null)}>Show all genes</button></p>}
  {picks?<p className="map-hint">An excluded well is not used in the calculation; its measurement is kept. Is a mastermix or water well named as a sample? Excluding it is enough to calculate. To keep it as a control, name it MM or H2O under Plate layout.</p>:culture?<CultureDetail culture={culture} onExclude={exclude}/>:!gene&&<p className="map-hint">Click a culture in the table, or a well on the plate, to see which wells belong together.</p>}
 </aside>
}

/** A run without a single culture is shown too: leaving it out would look as if it was never imported. */
function EmptyRun({title,rows,onLayout}:{title?:string;rows:WellRow[];onLayout?:()=>void}) {
 const unnamed=rows.some(row=>row.role==='unnamed')
 return <section className="check-samples" aria-label={title?`Samples of ${title}`:'Samples'}>{title&&<h4 className="run-title">{title}</h4>}
  <p className="design-sentence">{unnamed?'No well in this run has a sample name yet, so there are no cultures to check. ':'This run has only control wells, so there are no cultures to check. '}
   {unnamed&&<button type="button" className="text-button" disabled={!onLayout} title={onLayout?undefined:'Save or discard your changes first.'} onClick={onLayout}>Name the samples under Plate layout</button>}</p></section>
}

/** `save` tells whether it worked; the reason why not stands above the table. */
type Saving={saved:Exclusions;busy:boolean;save:(change:ExclusionChange)=>Promise<boolean>}
type RunProps=ConditionEdits&{run:Run|undefined;title?:string;rows:WellRow[];conditions:CheckCondition[];setup:RunSetup;exclusions:Saving}
/** One run: its design in a sentence, the genes that need a look, and its cultures beside their plate. */
function RunSamples({run,title,rows,conditions,setup,exclusions,...edits}:RunProps) {
 const [selected,setSelected]=useState<string|null>(null),[gene,setGene]=useState<string|null>(null),[allGenes,setAllGenes]=useState(false),[open,setOpen]=useState<string|null>(null)
 const cultures=conditions.flatMap(condition=>condition.cultures),byKey=new Map(cultures.map(culture=>[culture.key,culture])),cards=cultures.map(culture=>culture.card)
 const columns=geneColumns(geneCoverage(cards),setup.references,allGenes?Infinity:GENES_SHOWN)
 const unnamed=new Set(rows.filter(row=>row.role==='unnamed').map(row=>`${row.plate}:${row.well}`)).size
 const places=platePlaces(rows),show=(matches:(row:WellRow)=>boolean)=>setOpen(current=>placeWith(places,rows,matches,current??places[0]?.key??null))
 const mark=(key:string)=>{setGene(null);setSelected(key);show(row=>sampleKey(row.run,row.sample)===key)}
 const select=(key:string)=>key===selected?setSelected(null):mark(key)
 const {saved,busy,save}=exclusions,nameOf=(row:WellRow)=>byKey.get(sampleKey(row.run,row.sample))?.name??row.sample
 const highlight=(assay:string|null)=>{setSelected(null);setGene(assay);if(assay)show(row=>row.assay===assay)}
 return <section className="check-samples" aria-label={title?`Samples of ${title}`:'Samples'}>
  {title&&<h4 className="run-title">{title}</h4>}
  <p className="design-sentence">{designSentence(conditions.map(condition=>condition.cultures.length),cards.flatMap(card=>card.genes.map(value=>value.wells.length)))}</p>
  <GeneNotices notices={geneNotices(cards,card=>byKey.get(card.key)!.name,noticeContext(setup))} onGene={highlight} onCulture={mark}
   exclusion={{busy,wellsOf:({empty})=>empty?emptyWells(rows,empty.cultures,empty.assay):[],onExclude:wells=>void save(excludeWells(saved,wells,NO_CT))}}/>
  <ExcludedWells rows={rows} saved={saved} nameOf={nameOf} busy={busy} onSave={change=>void save(change)}/>
  <div className="check-samples-layout"><div className="check-samples-main">
   <CheckSamplesTable conditions={conditions} genes={columns.shown} selected={selected} onSelect={select} {...edits}/>
   <p className="table-note">Each dot is one qPCR well. The number is the mean Ct of the wells that gave one; excluded wells are left out.{columns.total>GENES_SHOWN&&<> {allGenes?`All ${columns.total} genes are shown.`:`${columns.shown.length} of ${columns.total} genes are shown: reference genes and genes with a missing Ct first.`} <button type="button" className="text-button" onClick={()=>setAllGenes(value=>!value)}>{allGenes?'Show fewer genes':`Show all ${columns.total} genes`}</button></>}{unnamed>0&&` ${unnamed} well${unnamed===1?' has':'s have'} no sample name and ${unnamed===1?'is':'are'} left out.`}</p>
  </div><PlatePanel run={run} rows={rows} places={places} open={open} onOpen={setOpen} cultures={byKey} selected={selected} gene={gene} onSelect={select} onGene={highlight} exclusions={exclusions}/></div>
 </section>
}

/** What was read from the file: per run the conditions, their cultures, and the qPCR wells of each culture. */
export function CheckSamples({experiment,annotations,run,groups,prefix,setupFor,onLayout,onExclude,...edits}:Props) {
 const [busy,setBusy]=useState(false),[problem,setProblem]=useState(''),saved=experiment.measurement_exclusions??NOTHING
 async function save(change:ExclusionChange):Promise<boolean> {
  setBusy(true);setProblem('')
  try{await onExclude(change);return true}catch(reason){setProblem(`Nothing was changed: the wells could not be saved.${reason instanceof Error?` ${reason.message}`:''}`);return false}finally{setBusy(false)}
 }
 const {presentation}=usePresentation(experiment.id),runs=experiment.parsed_summary?.runs??[]
 const fills=useMemo(()=>experimentFills(experiment.raw_records??[],annotations,presentation).group,[experiment.raw_records,annotations,presentation])
 const rows=useMemo(()=>wellRows(experiment.raw_records??[],annotations,saved),[experiment.raw_records,saved,annotations])
 const cards=useMemo(()=>sampleCards(rows),[rows]),conditions=checkConditions(groups,cards,group=>fills.get(group),prefix,edits.metadata)
 const setups=useMemo(()=>new Map((experiment.parsed_summary?.runs??[]).map(({id})=>[id,setupFor(id)])),[experiment.parsed_summary,setupFor])
 const shown=runs.filter(({id})=>run==='all'||run===id)
 return <>{prefix&&<p className="shared-name">All names start with <strong>{prefix.replace(/[\s_-]+$/,'')}</strong>. That part is left out below.</p>}
  {problem&&<p className="analysis-error" role="alert">{problem}</p>}
  {shown.map(one=>{
   const {id,name}=one,title=runs.length>1?name:undefined,here=rows.filter(row=>row.run===id),own=conditions.filter(condition=>condition.group.run===id)
   return own.length?<RunSamples key={id} run={one} title={title} rows={here} conditions={own} setup={setups.get(id)!} exclusions={{saved,busy,save}} {...edits}/>:<EmptyRun key={id} title={title} rows={here} onLayout={onLayout}/>
  })}</>
}
