import type {SampleMetadata} from './types'
import type {CheckCondition,Culture} from './checkSamples'
import {setupContext,type SetupSample} from './setupSamples'
import {hasCommaTime} from './timeTokens'
import {MeanCt,WellCount,WellDots} from './WellDots'

export type ConditionEdits={
 treatmentOf:(condition:CheckCondition)=>string;metadata:(row:SetupSample)=>SampleMetadata;checks:Record<string,string>
 onTreatment:(condition:CheckCondition,value:string)=>void;onConcentration:(condition:CheckCondition,value:number|null)=>void;onTime:(condition:CheckCondition,value:number|null)=>void
}
type Props=ConditionEdits&{conditions:CheckCondition[];genes:string[];selected:string|null;onSelect:(key:string)=>void}

const timeText=(metadata:SampleMetadata)=>`${metadata.time_unit==='hour'?'Hour':'Day'} ${metadata.timepoint}`
/** The treatment and dose as read from the names; a correction applies to every culture of the condition. */
function ConditionCell({condition,...edits}:ConditionEdits&{condition:CheckCondition}) {
 const {key,samples}=condition.group,{mixed}=condition,treatment=mixed.treatment?'':edits.treatmentOf(condition),metadata=edits.metadata(samples[0]),context=setupContext(metadata)
 const reasons=[...new Set(samples.map(sample=>edits.checks[sample.key]).filter(Boolean))]
 return <th scope="rowgroup" rowSpan={condition.cultures.length} className="condition-cell"><div className="condition-fields">
  <i className="condition-swatch" style={{background:condition.fill}}/>
  <input aria-label={`Treatment for group ${key}`} size={Math.min(24,Math.max(9,treatment.length))} value={treatment} placeholder={mixed.treatment?'mixed':undefined} onChange={event=>edits.onTreatment(condition,event.target.value)}/>
  <input aria-label={`Concentration (nM) for group ${key}`} type="number" min="0" step="any" value={mixed.dose?'':metadata.concentration_nm??''} placeholder={mixed.dose?'mixed':'dose'} title={mixed.dose?'These cultures have different doses. A value here applies to all of them.':'Concentration in nM. Leave it empty when there is none.'} onChange={event=>edits.onConcentration(condition,event.target.value===''?null:Number(event.target.value))}/><span>nM</span></div>
  {reasons.length>0&&<small className="name-check-badge" title={reasons.join('; ')}>check</small>}{samples.some(sample=>hasCommaTime(sample.name)||hasCommaTime(sample.metadata.condition))
   ?<label className="condition-time">{metadata.time_unit==='hour'?'Hour':'Day'}<input aria-label={`Time for group ${key}`} type="number" step="any" value={metadata.timepoint??''} placeholder="time" title="The time in this sample name has a comma. Leave it empty when there is no time point." onChange={event=>edits.onTime(condition,event.target.value===''?null:Number(event.target.value))}/></label>
   :metadata.timepoint!=null&&<small>{timeText(metadata)}</small>}{context&&<small>{context}</small>}</th>
}

function GeneCell({culture,assay}:{culture:Culture;assay:string}) {
 const genes=culture.card.genes.filter(gene=>gene.assay===assay)
 if(!genes.length)return <small>not measured</small>
 return <>{genes.map(gene=><div className="gene-result" key={gene.plate??''}><WellDots gene={gene} fill={culture.fill}/><span><MeanCt gene={gene}/><WellCount gene={gene}/>{genes.length>1&&<small>{gene.plate}</small>}</span></div>)}</>
}

/** One row per culture under its condition, with its qPCR wells per gene. */
export function CheckSamplesTable({conditions,genes,selected,onSelect,...edits}:Props) {
 return <div className="check-samples-scroll"><table className="check-samples-table">
  <thead><tr><th scope="col">Condition</th><th scope="col">Culture</th>{genes.map(gene=><th scope="col" key={gene}>{gene}</th>)}</tr></thead>
  {conditions.map(condition=><tbody key={condition.key}>{condition.cultures.map((culture,index)=><tr key={culture.key} data-selected={culture.key===selected||undefined}>
   {index===0&&<ConditionCell condition={condition} {...edits}/>}
   <th scope="row" className="culture-cell" onClick={()=>onSelect(culture.key)}><button type="button" aria-pressed={culture.key===selected} title={culture.card.sample}>Culture {culture.number}</button><small>{culture.short}</small>{culture.edited&&<small className="culture-own">{culture.edited}</small>}</th>
   {genes.map(gene=><td key={gene} data-gene={gene} onClick={()=>onSelect(culture.key)}><GeneCell culture={culture} assay={gene}/></td>)}
  </tr>)}</tbody>)}
 </table></div>
}
