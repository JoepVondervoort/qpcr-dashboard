import {useMemo,useState} from 'react'
import type {Experiment,SampleMetadata} from './types'
import {conditionRows,partialWarning} from './comparisonControls'
import {blockTitle,comparisonBlocks,conditionLabels,cultureNumbers,type ComparisonBlock} from './cultureOverview'
import {GeneNotices} from './GeneNotices'
import {byCondition,type SampleCard,type SampleGene,type WellRow} from './plateCheck'
import {analysisGroup} from './plotData'
import {controlsByCondition,noticeContext,type RunSetup} from './runSetup'
import {UNASSIGNED} from './sampleNumbering'
import {setupPrefix,setupSamples} from './setupSamples'
import {DotLegend,MeanCt,WellDots} from './WellDots'
import {geneColumns,geneCoverage,geneNotices} from './wellSignal'
import './cultureView.css'

/** More genes than this and a culture no longer reads at a glance. */
const GENES_SHOWN=5
const natural=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'})
const plural=(count:number,word:string)=>`${count} ${word}${count===1?'':'s'}`

const wellCount=(rows:WellRow[])=>new Set(rows.map(row=>JSON.stringify([row.plate,row.well]))).size
/** Wells grouped by name and gene, for controls and wells without a sample name. A1 exists on every plate, so the plate is named. */
function wellList(rows:WellRow[],plates:boolean):string[] {
 const groups=rows.reduce((found,row)=>{const key=`${row.role==='unnamed'?'':`${row.sample} · `}${row.assay}`;return {...found,[key]:[...(found[key]??[]),row]}},{} as Record<string,WellRow[]>)
 return Object.entries(groups).sort(([a],[b])=>natural(a,b)).map(([key,found])=>
  `${key}: ${found.map(r=>`${plates&&r.plate?`${r.plate} `:''}${r.well}${r.ct==null?'':` (Ct ${r.ct.toFixed(1)})`}`).join(', ')}`)
}

/** Everything known about one culture: its names, its cell line and the Ct of every well. */
function Details({card}:{card:SampleCard}) {
 const plates=new Set(card.genes.map(gene=>gene.plate)).size>1
 const facts:[string,string][]=[['Sample',card.sample],['Condition',card.group],['Cell line',card.cellLine],['Confluency',card.confluency],['Time',card.time],['In the export',card.instrument??'']]
 return <div className="culture-details"><dl className="check-facts">{facts.filter(([,value])=>value).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  <table className="culture-measurements"><thead><tr><th scope="col">Gene</th><th scope="col">qPCR wells (Ct)</th><th scope="col">Mean</th></tr></thead>
   <tbody>{card.genes.map(gene=><tr key={`${gene.assay}:${gene.plate??''}`}><th scope="row">{gene.assay}{plates&&gene.plate?<small> · {gene.plate}</small>:null}</th>
    <td>{gene.wells.map((w,index)=><span key={`${w.plate??''}:${w.well}`}>{index>0?', ':''}<span data-used={w.used||!w.excluded}>{w.well} {w.ct==null?'no Ct':w.ct.toFixed(1)}</span></span>)}</td>
    <td className="numeric">{gene.mean==null?'—':gene.mean.toFixed(2)}</td></tr>)}</tbody></table></div>
}

const shownGenes=(card:SampleCard,genes:string[]):SampleGene[]=>genes.flatMap(assay=>card.genes.filter(gene=>gene.assay===assay))
type CultureProps={card:SampleCard;number:string;label:string;fill:string|undefined;genes:string[];excluded:boolean;open:boolean;onToggle:()=>void}
/** One culture as a circle, with the qPCR wells it was measured in beside it. */
function Culture({card,number,label,fill,genes,excluded,open,onToggle}:CultureProps) {
 return <li className="culture-item" data-excluded={excluded||undefined}><button type="button" className="culture-circle" style={{background:fill}} aria-expanded={open} aria-label={`${label}, culture ${number}: ${open?'hide':'show'} details`} title={card.sample} onClick={onToggle}>{number}</button>
  <div className="culture-genes">{shownGenes(card,genes).map(gene=><div key={`${gene.assay}:${gene.plate??''}`}><span>{gene.assay}</span><WellDots gene={gene} fill={fill} line/><MeanCt gene={gene}/></div>)}</div>
  {excluded&&<small className="culture-note">Excluded from the calculation</small>}
  {open&&<Details card={card}/>}</li>
}

type ViewProps={cards:Map<string,SampleCard[]>;labels:Map<string,string>;fills:Map<string,string>;genes:string[];excluded:string[];open:string|null;onOpen:(key:string|null)=>void}
function Condition({condition,control,...view}:ViewProps&{condition:string;control:boolean}) {
 const cards=view.cards.get(condition)??[],numbers=cultureNumbers(cards),label=view.labels.get(condition)??condition,fill=view.fills.get(condition)
 const ordered=[...cards].sort((a,b)=>natural(numbers.get(a.key)!,numbers.get(b.key)!))
 return <section className="culture-condition" aria-label={`${label}${control?', control':''}`}><h5 title={condition}><i style={{background:fill}}/><span>{label}{control&&<small> control</small>}</span></h5>
  <ul>{ordered.map(card=><Culture key={card.key} card={card} number={numbers.get(card.key)!} label={label} fill={fill} genes={view.genes} excluded={view.excluded.includes(card.sample)} open={view.open===card.key} onToggle={()=>view.onOpen(view.open===card.key?null:card.key)}/>)}</ul></section>
}

function Block({block,...view}:ViewProps&{block:ComparisonBlock}) {
 const label=(condition:string)=>view.labels.get(condition)??condition,title=blockTitle(block,label)
 const partial=block.samples.length?partialWarning(block.samples,block.controls.map(row=>({...row,condition:label(row.condition)}))):null
 return <section className="culture-block" aria-label={title||'Cultures'} data-wide={block.conditions.length+block.controls.length!==2||undefined} data-single={block.conditions.length+block.controls.length===1||undefined}>{title&&<h4>{title}</h4>}{partial&&<p className="culture-partial">{partial}</p>}
  <div className="culture-pair">{block.conditions.map(row=><Condition key={row.condition} condition={row.condition} control={false} {...view}/>)}{block.controls.map(row=><Condition key={row.condition} condition={row.condition} control {...view}/>)}</div></section>
}

/** The conditions of one run beside what they are compared with: as chosen in Set up analysis, else as suggested. */
function runBlocks(experiment:Experiment,annotations:Record<string,SampleMetadata>,run:string,setup:RunSetup) {
 const samples=setupSamples(experiment,annotations).filter(row=>row.run===run),named=samples.filter(row=>row.metadata.role!=='technical_control'&&row.name!==UNASSIGNED)
 const groups=Object.fromEntries(named.map(row=>[row.name,analysisGroup(row.metadata)])),conditions=conditionRows(named,groups)
 const controls=controlsByCondition(conditions,setup.controlOf),prefix=setupPrefix(samples)
 return {blocks:comparisonBlocks(conditions,controls,setup.excluded),labels:conditionLabels(named.map(row=>({group:groups[row.name],metadata:row.metadata})),prefix),prefix,suggested:!setup.chosen&&Object.keys(controls).length>0}
}

type Props={experiment:Experiment;annotations:Record<string,SampleMetadata>;run:string;setup:RunSetup;cards:SampleCard[];rows:WellRow[];fills:Map<string,string>;onShowGene:(assay:string)=>void}
/** From culture to qPCR wells: every treatment next to its control, every culture with the wells it was measured in. */
export function PlateCheckCulture({experiment,annotations,run,setup,cards,rows,fills,onShowGene}:Props) {
 const [open,setOpen]=useState<string|null>(null),[allGenes,setAllGenes]=useState(false)
 const {blocks,labels,prefix,suggested}=useMemo(()=>runBlocks(experiment,annotations,run,setup),[experiment,annotations,run,setup])
 const byGroup=new Map(byCondition(cards).map(({group,cards:members})=>[group,members] as const)),named=blocks.map(block=>({...block,conditions:block.conditions.filter(row=>byGroup.has(row.condition)),controls:block.controls.filter(row=>byGroup.has(row.condition))})).filter(block=>block.conditions.length+block.controls.length>0)
 const columns=geneColumns(geneCoverage(cards),setup.references,allGenes?Infinity:GENES_SHOWN)
 const numbers=new Map([...byGroup.values()].flatMap(members=>[...cultureNumbers(members)]))
 const notices=geneNotices(cards,card=>`${labels.get(card.group)??card.group} · culture ${numbers.get(card.key)}`,noticeContext(setup))
 const wellCounts=[...new Set(cards.flatMap(card=>card.genes.map(gene=>gene.wells.length)))],perGene=wellCounts.length===1?`${plural(wellCounts[0],'qPCR well')} per gene`:'qPCR wells per gene'
 const unnamed=rows.filter(row=>row.role==='unnamed'),qc=rows.filter(row=>row.role==='control'),plates=new Set(rows.map(row=>row.plate)).size>1
 return <div className="culture-view">
  <div><h4 className="culture-heading">From culture to qPCR wells</h4><p className="helper-text">Each circle is one culture. Beside it are its {perGene}, with the mean Ct. Click a circle for the Ct of every well.{suggested?' What each treatment is compared with is suggested from the names; you confirm it in Set up analysis.':''}{prefix&&` All names start with ${prefix.replace(/[\s_-]+$/,'')}.`}</p></div>
  <GeneNotices notices={notices} onGene={onShowGene} onCulture={setOpen}/>
  {cards.length>0&&<><div className="culture-blocks">{named.map((block,index)=><Block key={`${block.kind}:${index}`} block={block} cards={byGroup} labels={labels} fills={fills} genes={columns.shown} excluded={setup.excluded} open={open} onOpen={setOpen}/>)}</div>
   <div className="culture-foot"><DotLegend/>{columns.total>GENES_SHOWN&&<button type="button" className="text-button" onClick={()=>setAllGenes(value=>!value)}>{allGenes?'Show fewer genes':`Show all ${columns.total} genes`}</button>}</div></>}
  {!cards.length&&<p>No well has a sample name yet. Name the samples under Plate layout.</p>}
  {qc.length>0&&<section className="culture-group" aria-label="Controls"><h4>Controls<small>{plural(wellCount(qc),'well')}</small></h4>
   <ul>{wellList(qc,plates).map(line=><li key={line}>{line}</li>)}</ul></section>}
  {unnamed.length>0&&<section className="culture-group culture-unnamed" aria-label="Wells without a sample name"><h4>Without a sample name<small>left out of the analysis</small></h4>
   <ul>{wellList(unnamed,plates).map(line=><li key={line}>{line}</li>)}</ul></section>}
 </div>
}
