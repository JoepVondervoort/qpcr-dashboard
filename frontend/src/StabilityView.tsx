import {useState,type ReactNode,type Ref} from 'react'
import './stability.css'
import type {RawRecord} from './types'
import {figureTheme} from './figureTheme'
import {palettes,seriesColor,type Presentation} from './presentation'
import {useElementWidth} from './useElementWidth'
import {fileStem,saveFile} from './download'
import {BarFigure} from './StabilityFigures'
import {CtSpreadFigure} from './CtSpreadFigure'
import {StabilityExport} from './StabilityExport'
import {stabilityLegends} from './stabilityLegend'
import {GENORM_HETEROGENEOUS,GENORM_HOMOGENEOUS,PAIRWISE_CUTOFF,SD_CUTOFF,sampleCts,spreadNote,stabilityAnalysis,stabilityCsv,stabilitySummary,wellCts,type GeneStability} from './stability'

type Props={title:string;records:RawRecord[];measured:string[];genes:string[];/** The sample numbers in records are read from the plate and not saved yet. */reading:boolean;/** Genes measured only in wells without a sample name. */unnamed:string[];onLayout:()=>void;included:(record:RawRecord)=>boolean;groupOf:(record:RawRecord)=>string
 presentation:Presentation;onGenes:(genes:string[])=>Promise<void>;renderCt:(assay:string)=>ReactNode;/** What the dots of the Ct figures show. */ctDotsChoice:ReactNode}

const UNASSIGNED=['Unassigned sample','Unassigned assay']
const cycles=(value:number|null,digits=2)=>value==null?'—':value.toFixed(digits)
const byName=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'})

function GeneNotes({gene}:{gene:GeneStability}) {
 const notes=[(gene.sd??0)>SD_CUTOFF&&`SD above ${SD_CUTOFF} cycle`,(gene.relativeShift??0)>SD_CUTOFF&&'moves with the condition']
  .filter((note):note is string=>Boolean(note))
 return notes.length?<span className="stability-note">{notes.join(' · ')}</span>:null
}

type ViewProps=Pick<Props,'title'|'records'|'included'|'presentation'|'onLayout'|'renderCt'>&{genes:string[]}
/** The export names no samples and the plate shows no clear pattern: the spread per gene, but no ranking, because geNorm works within a sample. */
function UnnamedWells({title,records,included,presentation,genes,onLayout,renderCt}:ViewProps) {
 const [frameRef,frameWidth]=useElementWidth<HTMLDivElement>()
 const theme=figureTheme(presentation.figureTheme),wells=wellCts(records.filter(record=>genes.includes(record.assay)),included),shown=genes.filter(gene=>wells.some(well=>well.ct[gene]!=null))
 const legend=stabilityLegends(stabilityAnalysis(wells,shown),{wells:true,reading:''}).spread
 const draw=(width:number,ref?:Ref<SVGSVGElement>)=><CtSpreadFigure samples={wells} genes={shown} groups={[]} colorOf={()=>null} color={palettes[presentation.palette].colors[0]} theme={theme} width={width} wells svgRef={ref}/>
 return <><div className="stability-summary" role="note"><p>The wells have no sample names yet, so you can see how much each gene varies, but not which genes are the most stable. The ranking compares the genes within each sample, so the workbench must know which wells hold the same sample.</p>
   <p><button type="button" className="text-button" onClick={onLayout}>Name the samples under Plate layout</button> to add the ranking and the number of reference genes you need.</p></div>
  {shown.length>0&&<figure className="stability-card" ref={frameRef}>
   <figcaption><strong>Ct of each gene, every well</strong><span>Each dot is one qPCR well. Line: median; band: middle half of the wells. The SD also contains the variation between wells of one sample.</span></figcaption>
   {draw((frameWidth??720)-2)}<StabilityExport name={`${fileStem(title)}-ct-spread`} label="Ct per gene" legend={legend} theme={theme} draw={draw}/>
  </figure>}
  <h4 className="stability-subheading">Ct per gene</h4>
  <div className="figure-grid stability-ct-grid">{genes.map(gene=><div key={gene}>{renderCt(gene)}</div>)}</div></>
}

/** A reference-gene stability experiment: raw Ct per gene and condition, a geNorm ranking and how many genes to use. */
export function StabilityView({title,records,measured,genes,reading,unnamed,onLayout,included,groupOf,presentation,onGenes,renderCt,ctDotsChoice}:Props) {
 const [pending,setPending]=useState<string[]|null>(null),[status,setStatus]=useState('')
 const [frameRef,frameWidth]=useElementWidth<HTMLDivElement>()
 const theme=figureTheme(presentation.figureTheme)
 // The new choice shows at once; it is replaced by the saved one, or rolled back if saving fails.
 const compared=(pending??genes).filter(gene=>measured.includes(gene))
 const samples=sampleCts(records.filter(record=>!UNASSIGNED.includes(record.sample)&&!UNASSIGNED.includes(record.assay)),{included,groupOf})
  .filter(sample=>compared.some(gene=>sample.ct[gene]!=null))
 const result=stabilityAnalysis(samples,compared)
 const groups=[...new Set(samples.map(sample=>sample.group))].sort(byName)
 // More conditions than palette colors would repeat hues: points stay neutral and the tooltip names the condition.
 const colored=groups.length<=palettes[presentation.palette].colors.length
 const colorOf=(group:string)=>colored?seriesColor(group,groups.indexOf(group),presentation):null
 const others=measured.filter(gene=>!compared.includes(gene))
 const ranked=result.genes.filter(gene=>gene.m!=null)
 const stem=fileStem(title),note=spreadNote(result),teal=palettes[presentation.palette].colors[0]
 const legends=stabilityLegends(result,{wells:false,reading:reading?'the samples are numbered from the pattern on the plate, not named by you':''})

 async function toggle(gene:string,on:boolean) {
  // One change at a time; inputs stay enabled so keyboard focus is not lost while saving.
  if(pending)return
  const next=on?[...compared,gene].sort((a,b)=>measured.indexOf(a)-measured.indexOf(b)):compared.filter(value=>value!==gene)
  setPending(next);setStatus('')
  try{await onGenes(next);setStatus(`${on?'Added':'Removed'} ${gene}. The ranking now compares ${next.length} gene${next.length===1?'':'s'}.`)}
  catch(error){setStatus(error instanceof Error?error.message:'Could not save the gene choice.')}
  finally{setPending(null)}
 }
 const half=Math.max(280,((frameWidth??720)-46)/((frameWidth??720)>720?2:1))
 const spread=(width:number,ref?:Ref<SVGSVGElement>)=><CtSpreadFigure samples={samples} genes={result.order} groups={groups} colorOf={colorOf} color={teal} theme={theme} width={width} svgRef={ref}/>
 const ranking=(width:number,ref?:Ref<SVGSVGElement>)=><BarFigure rows={ranked.map(gene=>({label:gene.assay,value:gene.m!,note:gene.rank===1?'best pair':`rank ${gene.rank}`}))} guides={[{value:GENORM_HOMOGENEOUS,label:String(GENORM_HOMOGENEOUS)},{value:GENORM_HETEROGENEOUS,label:String(GENORM_HETEROGENEOUS)}]} title="geNorm M" axisTitle="geNorm M (lower is more stable)" color={teal} theme={theme} width={width} svgRef={ref} italic/>
 const pairwise=(width:number,ref?:Ref<SVGSVGElement>)=><BarFigure rows={result.pairwise.map(entry=>({label:`V${entry.n}/${entry.n+1}`,value:entry.v}))} guides={[{value:PAIRWISE_CUTOFF,label:String(PAIRWISE_CUTOFF)}]} title="Pairwise variation" axisTitle="Pairwise variation V" color={theme.axis} theme={theme} width={width} svgRef={ref} digits={3}/>
 const saveTable=(kind:'samples'|'ranking',name:string)=>saveFile(stabilityCsv(result)[kind],'text/csv;charset=utf-8',`${stem}-${name}.csv`)
 const listed=[...result.complete,...result.incomplete].sort((a,b)=>byName(a.group,b.group)||byName(a.sample,b.sample))

 const heading=<div className="section-heading"><div><p className="eyebrow">Reference-gene stability</p><h3 id="stability-heading">Which genes stay stable across your samples?</h3>
  <p className="stability-lede">Raw Ct only: no target gene, control or fold change.</p></div></div>
 if(unnamed.length)return <section className="stability-view" aria-labelledby="stability-heading">{heading}<UnnamedWells title={title} records={records} included={included} presentation={presentation} genes={unnamed} onLayout={onLayout} renderCt={renderCt}/></section>
 return <section className="stability-view" aria-labelledby="stability-heading">
  {heading}
  <fieldset className="stability-genes" aria-busy={pending!==null}><legend>Genes compared</legend>
   {measured.map(gene=><label key={gene} className="filter-chip stability-chip"><input type="checkbox" checked={compared.includes(gene)} onChange={event=>void toggle(gene,event.target.checked)}/>{gene}</label>)}
   <p className="helper-text">Recognized reference genes are compared by default. Add a target gene to see how it behaves, or leave out a gene that was not measured in every sample.</p>
   <p role="status" className="helper-text">{status}</p>
  </fieldset>

  {reading&&<p className="stability-reading" role="note"><strong>Based on sample numbers read from the plate.</strong> The export names no samples. Check the pattern above: if it puts wells of different samples together, the ranking is wrong.</p>}
  <div className="stability-summary" role="note">{stabilitySummary(result).map(sentence=><p key={sentence}>{sentence}</p>)}
   {note&&<p>{note}</p>}
   {result.incomplete.length>0&&<p className="helper-text">{result.incomplete.length} sample{result.incomplete.length===1?' lacks':'s lack'} a compared gene and {result.incomplete.length===1?'is':'are'} left out of geNorm: {result.incomplete.slice(0,6).map(sample=>sample.sample).join(', ')}{result.incomplete.length>6?' …':''}.</p>}
  </div>

  {compared.length>0&&samples.length>0&&<figure className="stability-card" ref={frameRef}>
   <figcaption><strong>Ct of each gene across samples</strong><span>Each dot is one sample: the mean Ct of its qPCR wells. Line: median; band: middle half of the samples. Hover a dot to follow that sample through every gene: a sample that is high everywhere had less RNA, not unstable genes.</span></figcaption>
   {!colored&&<p className="helper-text">{groups.length} conditions are more than the palette has colors, so points are not colored. Hover a point to see its condition.</p>}
   {spread((frameWidth??720)-2)}
   <StabilityExport name={`${stem}-ct-spread`} label="Ct per gene" legend={legends.spread} theme={theme} draw={spread}><button className="quiet-button" onClick={()=>saveTable('samples','ct-per-sample')}>Ct per sample (CSV)</button></StabilityExport>
   <details className="stability-samples"><summary>Ct per sample (table)</summary><div className="results-table-wrap"><table>
    <caption>Mean Ct of each sample's qPCR wells, by condition</caption>
    <thead><tr><th scope="col">Condition</th><th scope="col">Sample</th>{result.order.map(gene=><th scope="col" key={gene}>{gene}</th>)}</tr></thead>
    <tbody>{listed.map(sample=><tr key={sample.key}><td>{sample.group}</td><th scope="row">{sample.sample}</th>{result.order.map(gene=><td key={gene}>{sample.ct[gene]==null?'—':sample.ct[gene].toFixed(2)}{sample.wells[gene]&&sample.wells[gene].used!==sample.wells[gene].total?<small> ({sample.wells[gene].used}/{sample.wells[gene].total} wells)</small>:null}</td>)}</tr>)}</tbody>
   </table></div></details>
  </figure>}

  {ranked.length>0&&<div className="stability-pair">
   <figure className="stability-card">
    <figcaption><strong>geNorm stability (M)</strong><span>Lower is more stable. The two best genes share the last step.</span></figcaption>
    {ranking(half)}
    <StabilityExport name={`${stem}-genorm-m`} label="geNorm M" legend={legends.ranking} theme={theme} draw={ranking}/>
   </figure>
   {result.pairwise.length>0&&<figure className="stability-card">
    <figcaption><strong>How many reference genes?</strong><span>Pairwise variation when the next gene is added; below {PAIRWISE_CUTOFF} the extra gene adds little.</span></figcaption>
    {pairwise(half)}
    <StabilityExport name={`${stem}-pairwise-variation`} label="pairwise variation" legend={legends.pairwise} theme={theme} draw={pairwise}/>
   </figure>}
  </div>}

  {result.genes.length>0&&<div className="results-table-wrap"><table className="stability-table">
   <caption>Stability of the compared genes, most stable first</caption>
   <thead><tr><th scope="col">Rank</th><th scope="col">Gene</th><th scope="col">Samples</th><th scope="col">Mean Ct</th><th scope="col">SD Ct</th><th scope="col" title="Highest minus lowest condition mean">Shift between conditions</th><th scope="col" title="The same after subtracting each sample's mean Ct of the two most stable genes (for those two, the other one): the part RNA input does not explain">Shift vs most stable genes</th><th scope="col">geNorm M</th><th scope="col">Notes</th></tr></thead>
   <tbody>{result.genes.map(gene=><tr key={gene.assay}><td>{gene.rank??'—'}</td><th scope="row">{gene.assay}</th><td>{gene.n}</td><td>{cycles(gene.mean)}</td><td>{cycles(gene.sd)}</td><td>{gene.shift==null?'—':`${cycles(gene.shift)} cycles`}</td><td>{gene.relativeShift==null?'—':`${cycles(gene.relativeShift)} cycles`}</td><td>{cycles(gene.m)}</td><td><GeneNotes gene={gene}/></td></tr>)}</tbody>
  </table><div className="stability-actions"><button className="quiet-button" onClick={()=>saveTable('ranking','stability-ranking')}>Download table (CSV)</button></div></div>}

  <details className="stability-methods"><summary>How these numbers are calculated</summary>
   <p>Each sample is the mean Ct of its qPCR wells; omitted, excluded and undetermined wells are left out. SD and the shift between conditions use every sample measured for that gene. geNorm M and pairwise variation use the {result.complete.length} samples measured for every compared gene.</p>
   <p>Ct differences are read as log2 ratios, assuming 100% amplification efficiency. geNorm M is a gene's mean SD of Ct differences with every other compared gene; the least stable gene is dropped and M recalculated until two remain (Vandesompele et al., 2002). M below {GENORM_HOMOGENEOUS} is typical of stable genes in similar samples, below {GENORM_HETEROGENEOUS} in mixed samples (Hellemans et al., 2007). A raw-Ct SD above {SD_CUTOFF} cycle is inconsistent in BestKeeper (Pfaffl et al., 2004).</p>
   <p>A shift that every gene shares is usually RNA input, not instability. The “shift vs most stable genes” column removes it by subtracting each sample's mean Ct of the two most stable genes (for those two, the other one), which is closer to what a reference gene must not do.</p>
  </details>

  <h4 className="stability-subheading">{groups.length>1?'Ct per condition':'Ct per gene'}</h4>
  {ctDotsChoice&&<div className="ct-dots-bar">{ctDotsChoice}</div>}
  <div className="figure-grid stability-ct-grid">{compared.map(gene=><div key={gene}>{renderCt(gene)}</div>)}</div>
  {others.length>0&&<details className="stability-others"><summary>Other genes on the plate · {others.join(', ')}</summary><div className="figure-grid stability-ct-grid">{others.map(gene=><div key={gene}>{renderCt(gene)}</div>)}</div></details>}
 </section>
}
