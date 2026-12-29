import {mean} from './plotData'

type GroupDeltas={condition:string;is_baseline:boolean;samples?:string[];baseline_samples?:string[];delta_ct_values?:number[]}
type Comparison={condition:string;baseline_samples?:string[]}

/** The ΔCt of the chosen control cultures; null when a value cannot be matched to its culture. */
function chosenDeltas(control:GroupDeltas,names:string[]|undefined):number[]|null {
 const values=control.delta_ct_values??[],samples=control.samples??[]
 if(!names||samples.every(sample=>names.includes(sample)))return values
 return samples.length===values.length?values.filter((_,index)=>names.includes(samples[index])):null
}

/**
 * Per-culture log2 fold changes for small dot plots: log2 FC = mean control ΔCt − culture ΔCt, the same −ΔΔCt the
 * analysis uses. Each condition is set against its own control; controls of different comparisons are never pooled.
 * Null when no control ΔCt values were saved.
 */
export function conditionDots(groups:GroupDeltas[],comparisons:Comparison[]):{values:Record<string,number[]>;domain:[number,number]}|null {
 const controls=groups.filter(group=>group.is_baseline&&group.delta_ct_values?.length)
 if(!controls.length)return null
 // Results saved before controls were recorded per comparison have one shared control.
 const deltasOf=(group:GroupDeltas):number[]=>{
  // A control is set against the cultures that define its 1×, which may be only some of its own.
  const names=group.is_baseline?group.baseline_samples:comparisons.find(comparison=>comparison.condition===group.condition)?.baseline_samples
  const used=group.is_baseline&&!names?[group]:controls.filter(control=>!names||control.samples?.some(sample=>names.includes(sample)))
  return used.map(control=>chosenDeltas(control,names)).reduce<number[]|null>((all,values)=>all&&values&&[...all,...values],[])??[]
 }
 // One control condition per group unless several were chosen together; then their cultures count equally.
 const values=Object.fromEntries(groups.map(group=>{
  const reference=mean(deltasOf(group))
  return [group.condition,reference==null?[]:(group.delta_ct_values??[]).map(delta=>reference-delta)]
 }))
 const all=[0,...Object.values(values).flat()],low=Math.min(...all),high=Math.max(...all),pad=Math.max(.25,.08*(high-low))
 return {values,domain:[low-pad,high+pad]}
}
