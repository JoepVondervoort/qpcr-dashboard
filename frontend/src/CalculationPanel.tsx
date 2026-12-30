import type {ReactNode} from 'react'
import type {AnalysisResult,RawRecord} from './types'
import type {SampleRef} from './FigureMarks'
import type {YScale} from './logScale'
import {SPREAD_NAME,type Spread} from './errorBars'
import {calculationSteps,conditionStep,cycles,defaultCulture,folds,type CalculationSteps,type ConditionStep,type GeneStep} from './calculation'

type Props={analyses:AnalysisResult[];selected:SampleRef|null;onSelect:(run:string,sample:string)=>void;records:RawRecord[];exclusions:Record<string,string>;scale:YScale;spreadKind:Spread
 /** Sample name without the part that all names share. */
 short:(sample:string)=>string
 /** Whether the filters leave this culture in the chart. */
 shown:(run:string,sample:string)=>boolean
 runLabel:(run:string)=>string;stale:(result:AnalysisResult)=>boolean}

function Step({title,formula,children}:{title:string;formula?:ReactNode;children?:ReactNode}) {
 return <li><div><strong>{title}</strong>{children}</div>{formula&&<p className="calculation-formula">{formula}</p>}</li>
}

function GeneRow({gene}:{gene:GeneStep}) {
 return <tr><th scope="row"><span className="gene-symbol">{gene.gene}</span><small>{gene.role==='target'?'target':'reference'}</small></th>
  <td>{gene.wells.length?gene.wells.map((well,i)=><span className="calculation-well" key={i}>{well.well&&<small>{well.well}</small>}{well.ct.toFixed(2)}</span>):'no usable Ct'}
   {gene.leftOut.length>0&&<p className="calculation-left-out">Left out: {gene.leftOut.map(well=>`${well.well}${well.ct==null?'':` (${well.ct.toFixed(2)})`}: ${well.reason}`).join('; ')}</p>}</td>
  <td className="calculation-mean">{cycles(gene.mean)}</td></tr>
}

function CultureSteps({steps,short}:{steps:CalculationSteps;short:(sample:string)=>string}) {
 const references=steps.genes.filter(gene=>gene.role==='reference'),target=steps.genes[0]
 const control=steps.controls.length===1?`ΔCt of ${short(steps.controls[0].sample)}`:'mean ΔCt of the control'
 return <>
  <Step title="Average the qPCR wells of this culture"><table><thead><tr><th>Gene</th><th>Ct of each well</th><th>Mean Ct</th></tr></thead><tbody>{steps.genes.map(gene=><GeneRow key={gene.gene} gene={gene}/>)}</tbody></table></Step>
  {references.length>1&&<Step title="Average the reference genes" formula={<>({references.map(gene=>cycles(gene.mean)).join(' + ')}) ÷ {references.length} = <b>{cycles(steps.referenceMean)}</b></>}><p>Each reference gene counts the same.</p></Step>}
  <Step title="ΔCt: correct for the amount of cDNA" formula={<>{cycles(steps.targetMean)} − {cycles(steps.referenceMean)} = <b>{cycles(steps.deltaCt)}</b></>}><p>{target.gene} minus the reference {references.length>1?'genes':'gene'}.</p></Step>
  <Step title="ΔCt of the control" formula={steps.controls.length>1?<>({steps.controls.map(item=>cycles(item.deltaCt)).join(' + ')}) ÷ {steps.controls.length} = <b>{cycles(steps.controlDeltaCt)}</b></>:<b>{cycles(steps.controlDeltaCt)}</b>}><p>{steps.controls.length?steps.controls.map(item=>short(item.sample)).join(', '):'No control is set.'}{steps.isControl?' (this culture is one of them)':''}</p></Step>
  <Step title="ΔΔCt: compare with the control" formula={<>{cycles(steps.deltaCt)} − {cycles(steps.controlDeltaCt)} = <b>{cycles(steps.deltaDeltaCt)}</b></>}><p>ΔCt of this culture minus the {control}.</p></Step>
  <Step title="Fold change" formula={<>2<sup>−({cycles(steps.deltaDeltaCt)})</sup> = <b>{folds(steps.foldChange)}</b><br/>log₂ fold change = <b>{cycles(steps.log2FoldChange)}</b></>}><p>Every cycle earlier means twice as much template.</p></Step>
 </>
}

function ChartStep({step,short}:{step:ConditionStep;short:(sample:string)=>string}) {
 const log=step.scale==='log2',n=step.cultures.length,spread=step.spread==null?'':`${log?` ×/÷ ${(2**step.spread).toFixed(2)}`:` ± ${step.spread.toPrecision(2)}`} (${SPREAD_NAME[step.spreadKind]})`
 return <Step title={`${step.condition} in the chart`} formula={<><b>{folds(step.center)}</b>{spread}</>}>
  <p>{log?'Geometric mean':'Mean'} of {step.cultures.length} culture{step.cultures.length===1?'':'s'}: {step.cultures.map(culture=>`${short(culture.sample)} ${folds(culture.foldChange)}`).join(', ')}.</p>
  {step.sd!=null&&step.spread!=null&&step.spreadKind==='sem'&&<p>SEM = SD ÷ √n = {step.sd.toPrecision(2)} ÷ √{n} = {step.spread.toPrecision(2)}{log?' (in log₂ fold change)':''}.</p>}</Step>
}

/** From the qPCR wells of one culture to its dot and the line of its condition, with the scientist's own numbers. */
export function CalculationPanel({analyses,selected,onSelect,records,exclusions,scale,spreadKind,short,shown,runLabel,stale}:Props) {
 const known=selected&&analyses.some(result=>result.run_id===selected.run&&result.samples.some(row=>row.sample===selected.sample))
 const culture=known?selected:defaultCulture(analyses),result=analyses.find(item=>item.run_id===culture?.run)
 const steps=culture&&result?calculationSteps(result,culture.sample,records,result.excluded_measurements??exclusions):null
 if(!culture||!result||!steps)return <p>No culture in this selection has a saved calculation.</p>
 const condition=conditionStep(result,culture.sample,scale,sample=>shown(result.run_id,sample),spreadKind)
 const groups=analyses.flatMap(item=>[...new Set(item.samples.flatMap(row=>item.sample_groups?.[row.sample]?[item.sample_groups[row.sample]]:[]))].map(name=>({item,name})))
 return <div className="calculation-panel">
  <label>Culture<select aria-label="Culture to explain" value={JSON.stringify([culture.run,culture.sample])} onChange={event=>{const [run,sample]=JSON.parse(event.target.value) as [string,string];onSelect(run,sample)}}>
   {groups.map(({item,name})=><optgroup key={`${item.run_id}:${name}`} label={analyses.length>1?`${name} · ${runLabel(item.run_id)}`:name}>{item.samples.filter(row=>item.sample_groups?.[row.sample]===name).map(row=><option key={row.sample} value={JSON.stringify([item.run_id,row.sample])}>{short(row.sample)}</option>)}</optgroup>)}</select></label>
  {stale(result)&&<p className="calculation-note" data-level="warn">These are the saved numbers. The samples, design or left-out wells changed since, so recalculate to update them.</p>}
  {steps.problem&&<p className="calculation-note" data-level="warn">No fold change for this culture: {steps.problem}</p>}
  {!steps.problem&&!steps.reproduces&&<p className="calculation-note" data-level="warn">These steps do not give the saved fold change exactly. Recalculate this run before you rely on it.</p>}
  <ol className="calculation-steps"><CultureSteps steps={steps} short={short}/>{condition&&!steps.problem&&<ChartStep step={condition} short={short}/>}</ol>
  <p className="calculation-foot">Rounded for display; calculated with full precision.</p>
 </div>
}
