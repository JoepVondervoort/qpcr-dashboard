import {commaReadings} from './commaNumbers'
import {splitAddedDose} from './concentrations'
import type {SampleMetadata} from './types'

// Mirrors backend/qpcr_engine/sample_metadata.py so suggestions and group labels agree; tests/timeNames.json holds both to the same answers.
// Numbers joined by commas are taken together; commaNumbers decides what the comma means.
const LIST='\\d+(?:\\.\\d+)?(?:,\\d+(?:\\.\\d+)?)*',NUMBER=`(-?${LIST})`
// A word unit, then a number: "day 0", "Day21", "_day0", "dpt3". A letter or digit right before the unit makes it part of another word.
const WORD_FIRST=new RegExp(`(?<![a-z0-9])(days?|dpt|hours?|hrs?)\\s*${NUMBER}(?![a-z0-9])`,'i')
// "72h", "48 hpt", "7 days"; a bare "d" is left out because "3D" is usually a culture format.
const NUMBER_FIRST=new RegExp(`(?<!\\d,)(?:(?<![a-z0-9.])|(?<=[a-z.])(?=\\d+(?:\\.\\d+)?,\\d))(${LIST})\\s*(hours?|hrs?|hpt|h|days?|dpt)(?![a-z0-9])`,'i')
// "d7" is read as day 7; a single "h" before a number never means hours (H1, H9 and NCI-H1299 are cell lines).
const LETTER_FIRST=new RegExp(`(?<![a-z0-9])(d)\\s*${NUMBER}(?![a-z0-9])`,'i')
// "day 0,5 nM": the number behind the comma has a unit of its own, so the day is 0.
const OTHER_QUANTITY=/^(?:,\d|\s*(?:[pnuµμm]?M|[npuµμm]?g|[nuµμm]?l|mins?|h|hrs?|hours?|hpt|days?|dpt|%|x)(?![a-z0-9]))/i
const REPLICATE=/\.(\d+)$/
const REPLICATE_THEN_LABEL=/^(.*?(?<![a-z0-9])(?:days?|dpt|d|hours?|hrs?)\s*\d+(?:,\d+)*)\.(\d+)\s+([^\s.][^.]*)$/i
const PATTERNS=[[WORD_FIRST,false],[NUMBER_FIRST,true],[LETTER_FIRST,false]] as const

type TimeReading={value:number;start:number;end:number}
/** A time point in a name. Without a value its comma can mean several things, its readings. `alone`: what versions before 0.2.5 read, the 5 of "1,5 h". */
export type TimeToken={value:number|null;unit:'day'|'hour';start:number;end:number;readings:TimeReading[];alone:TimeReading|null}

export function findTime(text:string):TimeToken|null {
 for(const [pattern,numberFirst] of PATTERNS){
  const match=text.match(pattern)
  if(match?.index==null)continue
  const [number,word]=numberFirst?[match[1],match[2]]:[match[2],match[1]],start=match.index,end=start+match[0].length
  const unit=/^h/i.test(word)?'hour' as const:'day' as const,numberStart=numberFirst?start:end-number.length,[first]=number.split(',')
  if(!numberFirst&&(number.includes(',')||text[end]===',')&&OTHER_QUANTITY.test(text.slice(end)))return {value:Number(first),unit,start,end:numberStart+first.length,readings:[],alone:null}
  if(!number.includes(','))return {value:Number(number),unit,start,end,readings:[],alone:null}
  const found=commaReadings(number.replace(/^-/,''),text.slice(0,numberStart),!numberFirst),signed=(value:number)=>number.startsWith('-')&&value?-value:value
  const alone=numberFirst?{value:found.alone,start:start+number.lastIndexOf(',')+1,end}:{value:signed(found.alone),start,end:numberStart+first.length}
  const readings=found.options.map(signed).map(value=>value===alone.value&&found.clear==null?alone:{value,start,end})
  return {value:found.clear==null?null:signed(found.clear),unit,start,end,readings,alone}
 }
 return null
}
/**
 * The part of a name that says this time: of "1,5 h" all for 1.5 hours, and "5 h" for 5 hours. Null when a time with a
 * comma says something else: the name then stays as typed, so that two conditions keep two names.
 */
export function timeAt(text:string,{timepoint,time_unit}:Pick<SampleMetadata,'timepoint'|'time_unit'>):Pick<TimeToken,'start'|'end'>|null {
 const token=findTime(text)
 if(!token?.alone)return token
 return token.unit===time_unit?[...token.readings,token.alone].find(({value})=>value===timepoint)??null:null
}
/** Whether the time in this name or condition holds a comma: step 1 then shows a field for it. */
export const hasCommaTime=(name:string)=>Boolean(findTime(splitReplicate(name).condition)?.alone)
/**
 * The series without a time that holds a comma, for the time point as it is now. A label of the scientist's own stays.
 * The answer to an unclear time can have left another part of the name in the series ("drug 1," of "drug 1,5 h").
 */
export function seriesAt(metadata:Pick<SampleMetadata,'condition'|'series'|'timepoint'|'time_unit'>):string {
 const {condition,series}=metadata,[name,added]=splitAddedDose(condition),token=findTime(name)
 const without=(text:string,part:Pick<TimeToken,'start'|'end'>|null)=>part?withoutTime(text,part)||text:text
 if(token?.alone&&[condition,...[...token.readings,token.alone].map(part=>without(name,part)+added)].includes(series))return without(name,timeAt(name,metadata))+added
 return findTime(series)?.alone?without(series,timeAt(series,metadata)):series
}

/** Remove the time token and join what remains with the separator that surrounded it. */
export function withoutTime(text:string,token:Pick<TimeToken,'start'|'end'>):string {
 const left=text.slice(0,token.start),right=text.slice(token.end)
 const leftCore=left.replace(/[ _-]+$/,''),rightCore=right.replace(/^[ _-]+/,'')
 const gap=left.slice(leftCore.length)||right.slice(0,right.length-rightCore.length)
 const separator=gap.replace(/ /g,'').slice(0,1)||' '
 return leftCore&&rightCore?`${leftCore}${separator}${rightCore}`:leftCore||rightCore
}

/** The final ".N" is the biological replicate; in "day 21.2 RS" the label after it belongs to the condition. */
export function splitReplicate(name:string):{condition:string;replicate:string} {
 const text=name.trim(),replicate=text.match(REPLICATE)
 if(replicate?.index!=null)return {condition:text.slice(0,replicate.index).trim(),replicate:replicate[1]}
 const labelled=text.match(REPLICATE_THEN_LABEL)
 return labelled?{condition:`${labelled[1]} ${labelled[3].trim()}`,replicate:labelled[2]}:{condition:text,replicate:''}
}
