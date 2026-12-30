/** What one dot of a figure stands for. A culture is measured in several qPCR wells, so a Ct figure can show either. */
import {mean,type Observation} from './plotData'

export type CtDots='cultures'|'wells'|'both'
export const CT_DOTS:Record<CtDots,{label:string;title:string}>={
 cultures:{label:'Culture means',title:'One dot per cell culture: the mean Ct of its qPCR wells'},
 wells:{label:'qPCR wells',title:'One dot per qPCR well: every Ct as it was measured'},
 both:{label:'Both',title:'A large dot per cell culture, with its qPCR wells as small dots'},
}

/** The number of qPCR wells behind each culture. Wells without a sample name are no cultures. */
export const cultureWells=(points:Pick<Observation,'values'|'unnamed'>[]):number[]=>
 points.filter(point=>!point.unnamed&&point.values.length>0).map(point=>point.values.length)

/** With one well per culture there is nothing to choose: the well is the culture. */
export const hasDotChoice=(wells:number[])=>wells.some(count=>count>1)

const range=(counts:number[])=>{const low=Math.min(...counts),high=Math.max(...counts);return low===high?`${low}`:`${low}–${high}`}

/** "4", "2–4", or nothing when the number of wells is not known. */
export const wellsText=(wells:number[])=>wells.length?range(wells):''

/** The sentence that stands with every figure. */
export function dotMeaning(kind:'ct'|'expression',dots:CtDots,wells:number[]):string {
 if(kind==='expression')return 'Each dot is the fold change of one cell culture'
 if(wells.length&&!hasDotChoice(wells))return 'Each dot is one cell culture, measured in one qPCR well'
 const count=wellsText(wells),culture=`is one cell culture: the mean Ct of its ${count?`${count} `:''}qPCR wells`
 if(dots==='both')return `Each large dot ${culture}. Each small dot is one of those wells`
 return dots==='wells'?`Each dot is one qPCR well${count?`, ${count} per cell culture`:''}`:`Each dot ${culture}`
}

/** On the y-axis, so that an exported figure also says what its dots are. */
export const ctAxisTitle=(dots:CtDots)=>({cultures:'Mean Ct per culture',wells:'Ct per qPCR well',both:'Ct'})[dots]

/** Wells that are not part of a culture always stand for themselves. */
export const UNNAMED_DOTS='Each dot is one qPCR well. No mean or n: the wells have no sample name yet'
export const CONTROL_DOTS='Each dot is one qPCR well of a technical control, shown as a quality check only'

export const LEFT_OUT_CROSS='red cross: a qPCR well that was left out'

/** The measurements that have a dot or cross of their own; with culture means that is one value per culture. */
export function drawnValues({values,omitted=[]}:Pick<Observation,'values'|'omitted'>,dots:CtDots):number[] {
 const average=mean(values)
 return [...(dots!=='cultures'?values:average==null?[]:[average]),...omitted]
}
