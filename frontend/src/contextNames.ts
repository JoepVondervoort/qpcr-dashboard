/** A cell line or confluency filled in beside the name belongs to the condition's name (backend: contexts.py). */
import type {SampleMetadata} from './types'

type Context=Partial<Pick<SampleMetadata,'cell_line'|'confluency'>>
const SEPARATOR=' · '
const escaped=(character:string)=>character.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')

/** Whether the label already says this word, also when it is written with other spaces, dashes or capitals. */
function says(label:string,word:string):boolean {
 const letters=[...word.replace(/[\s_-]+/g,'')].map(escaped).join('[\\s_-]*')
 return letters!==''&&new RegExp(`(?<![\\p{L}\\d])${letters}(?![\\p{L}\\d])`,'iu').test(label)
}

/** Only a number beside the word counts: the 80 in "confluent p21 80 nM" is a dose. */
function saysConfluency(label:string,number:string):boolean {
 const value=`(?<![\\d.])${escaped(number)}\\s*%?`
 return new RegExp(`${value}[\\s_-]*confluen|confluen[a-z]*[\\s_-]*${value}(?![\\d.]|\\s*[a-z])`,'i').test(label)
}

function confluencyPart(value:string,label:string):string {
 const percent=value.match(/^(\d+(?:\.\d+)?)\s*(?:%|$)/)?.[1]
 if(!percent)return says(label,value)?'':value
 const number=Number(percent).toString()
 return saysConfluency(label,number)?'':`${number}% confluency`
}

/** "p21" of HeLa is "HeLa · p21": cultures of two cell lines are never one condition. */
export function withContext(label:string,{cell_line,confluency}:Context):string {
 const line=cell_line?.trim()??'',density=confluency?.trim()??''
 return [line&&!says(label,line)?line:'',density?confluencyPart(density,label):'',label].filter(Boolean).join(SEPARATOR)
}
