const labels:Record<string,string>={assessed:'Assessed',not_assessable:'Not assessable'}

/** p-values keep four significant figures so a value just above alpha never displays as alpha itself. */
export const formatP=(value:number|null|undefined)=>value==null?'—':value<.001?'< 0.001':String(Number(value.toPrecision(4)))

export function normalityLabel(status:string):string {
 if(labels[status])return labels[status]
 const words=status.replaceAll('_',' ').trim()
 return words?words[0].toUpperCase()+words.slice(1):'Unknown'
}

// Results saved before the wording changed still say "biological samples".
const SMALL_N=/^(.+): fewer than three complete (?:biological samples|cultures); (.+)$/

/** Merge the per-condition small-n caveat into one sentence; other warnings are kept as written. */
export function condenseWarnings(warnings:string[]):string[] {
 const small=warnings.map(warning=>warning.match(SMALL_N)).filter((match):match is RegExpMatchArray=>Boolean(match))
 if(small.length<2)return warnings
 const merged=`${small.length} conditions (${small.map(match=>match[1]).join(', ')}) have fewer than three complete cultures; ${small[0][2]}`
 return [merged,...warnings.filter(warning=>!SMALL_N.test(warning))]
}

type Counts={corrected_comparison_count?:number;batch_planned_comparison_count?:number;planned_comparison_count?:number;comparisons:unknown[]}
/** How many comparisons share one correction. Earlier versions also counted planned comparisons that could not be tested. */
export const correctedCount=(stats:Counts):number=>stats.corrected_comparison_count??stats.batch_planned_comparison_count??stats.planned_comparison_count??stats.comparisons.length

export function correctionText(stats:Counts):string {
 const count=correctedCount(stats)
 if(count<=1)return ''
 return stats.corrected_comparison_count==null?` The adjusted p-value is corrected for all ${count} planned comparisons, tested or not (Holm).`
  :` The adjusted p-value is corrected for the ${count} comparisons that could be tested in this calculation (Holm).`
}

type Group={is_baseline:boolean;n:number;fold_change_mean:number|null;fold_change_sd:number|null;above_threshold:boolean|null;replicates_above_threshold:number|null}
export const rounded=(value:number|null|undefined)=>value==null?'—':String(Number(value.toPrecision(3)))

/** Null without a fold change, for example when the gene has no Ct in the control. */
export const foldText=(group:Group)=>group.fold_change_mean==null?null
 :{mean:`${rounded(group.fold_change_mean)}×`,spread:group.fold_change_sd==null?'':`± ${rounded(group.fold_change_sd)} SD`}

export function thresholdText(group:Group):string {
 if(group.fold_change_mean==null)return group.is_baseline?'Control, without a usable result for this gene':'No fold change for this gene; the reason is in the table below'
 if(group.is_baseline)return 'Control'
 return `${group.above_threshold?'Mean meets':'Mean below'} the effect threshold · ${group.replicates_above_threshold}/${group.n} cultures meet it`
}
