/** How the conditions of one figure are named: what they share once, and a treatment beside its control under what those two share. */
import type {Compared} from './comparisonOrder'
import {sharedPrefix} from './sampleNames'

export type AxisItem=Compared&{key:string}
export type Bracket={label:string;keys:string[]}
export type ConditionAxis={
 /** Words that every condition starts with. */shared:string
 /** What is left to say about each condition. */short:Record<string,string>
 brackets:Bracket[]
 /** Every bracket holds the same control and the same treatment, so two colors can name them. */pair:{control:string;treatment:string}|null
 /** The one name of all controls, without the part that differs per bracket. */controlName:string|null}

const UNIT=/^(?:[pnuµμ]?M|[nuµμm]?g|h|hours?|days?|%)$/i
/** Words, with a number kept beside its unit. */
export function labelWords(label:string):string[] {
 return label.split(/\s+/).filter(Boolean).reduce<string[]>((words,word)=>words.length&&UNIT.test(word)&&/^\d+(?:[.,]\d+)?$/.test(words.at(-1)!)?[...words.slice(0,-1),`${words.at(-1)} ${word}`]:[...words,word],[])
}
/** "25 nM" and "25nm" are one dose, however it was typed. */
const sameWord=(word:string)=>/^\d/.test(word)?word.replace(/\s+/g,'').replace(/[μµ]/g,'u').toLowerCase():word
const same=(lists:string[][],at:(list:string[],index:number)=>string|undefined)=>{let n=0;while(lists.every(list=>{const word=at(list,n),first=at(lists[0],n);return word!==undefined&&first!==undefined&&sameWord(word)===sameWord(first)}))n++;return n}
const readable=(words:string[])=>/[\p{L}\d]/u.test(words.join(''))
/** Words as a name, without a separating dot that lost its neighbour. */
const named=(words:string[])=>words.join(' ').replace(/^[·\s]+|[·\s]+$/g,'').replace(/·(?:\s*·)+/g,'·')

type Split={label:string;short:string[]}
/** The ways to say the common part of one comparison above the names; the dose first, then the start, then the end. */
function splits(members:string[][]):Split[] {
 const start=same(members,(list,i)=>list[i]),end=same(members,(list,i)=>list[list.length-1-i])
 const cut=(from:number,to:number):Split[]=>{
  if(from+to===0||members.some(list=>list.length<=from+to||!readable(list.slice(from,list.length-to))))return []
  const [first]=members
  return [{label:named([...first.slice(0,from),...first.slice(first.length-to,first.length)]),short:members.map(list=>named(list.slice(from,list.length-to)))}]
 }
 const dose=end>0&&/\d/.test(members[0].at(-1)!)
 return [...(dose?cut(0,end):[]),...cut(start,0),...cut(0,end),...cut(start,end)]
}

function bracketsOf(groups:{items:AxisItem[];words:string[][]}[]):{brackets:Bracket[];short:Record<string,string>}|null {
 const options=groups.map(group=>group.items.length>1?splits(group.words):[])
 if(groups.filter(group=>group.items.length>1).length<2||options.some((list,i)=>groups[i].items.length>1&&!list.length))return null
 // A control or treatment that stands alone is read with the names of the complete comparisons.
 const known=new Set(options.flatMap(list=>list[0]?.short??[]))
 const alone=(words:string[]):Split[]=>[...known].flatMap(name=>{const n=labelWords(name).length;if(words.length<=n)return []
  return words.slice(0,n).join(' ')===name?[{label:words.slice(n).join(' '),short:[name]}]:words.slice(-n).join(' ')===name?[{label:words.slice(0,-n).join(' '),short:[name]}]:[]})
 const all=options.map((list,i)=>list.length?list:alone(groups[i].words[0]))
 if(all.some(list=>!list.length))return null
 const first=all.map(list=>list[0]),repeated=(label:string)=>first.filter(split=>split.label===label).length>1
 const chosen=first.map((split,i)=>repeated(split.label)?all[i].at(-1)!:split)
 if(new Set(chosen.map(split=>split.label)).size<chosen.length||chosen.some(split=>new Set(split.short).size<split.short.length))return null
 return {brackets:chosen.map((split,i)=>({label:split.label,keys:groups[i].items.map(item=>item.key)})),short:Object.fromEntries(chosen.flatMap((split,i)=>groups[i].items.map((item,j)=>[item.key,split.short[j]])))}
}

/** Conditions in the order of the figure (see comparisonOrder), named as briefly as stays clear. */
export function conditionAxis(items:AxisItem[]):ConditionAxis {
 const prefix=sharedPrefix(items.map(item=>item.label)),rest=(label:string)=>label.slice(prefix.length)
 const plain=Object.fromEntries(items.map(item=>[item.key,rest(item.label)]))
 const controls=[...new Set(items.map(item=>item.control))]
 const grouped=controls.every(Boolean)?bracketsOf(controls.map(control=>{const own=items.filter(item=>item.control===control);return {items:own,words:own.map(item=>labelWords(rest(item.label)))}})):null
 const short=grouped?.short??plain
 const names=(control:boolean)=>[...new Set(items.filter(item=>item.isControl===control).map(item=>short[item.key]))]
 const [own,treated]=[names(true),names(false)]
 const pair=grouped&&own.length===1&&treated.length===1&&own[0]!==treated[0]?{control:own[0],treatment:treated[0]}:null
 return {shared:named([prefix.trim()]),short,brackets:grouped?.brackets??[],pair,controlName:own.length===1&&(grouped||controls.length===1)?own[0]:null}
}

const MAX_LINES=3,TURNED_LENGTH=24
function wrapWords(words:string[],length:number):string[] {
 return words.reduce<string[]>((lines,word)=>{const last=lines.at(-1);return last!==undefined&&`${last} ${word}`.length<=length?[...lines.slice(0,-1),`${last} ${word}`]:[...lines,word]},[])
}
/** Labels stand under their condition when every word fits there; otherwise all are turned, because a cut word cannot be read. */
export function labelPlan(labels:string[],slot:number,size:number):{turned:boolean;lines:string[][]} {
 const length=Math.floor(slot/(size*.56)),words=labels.map(labelWords)
 const upright=words.map(list=>wrapWords(list,length))
 const fits=upright.every(lines=>lines.length<=MAX_LINES&&lines.every(line=>line.length<=length))
 return fits?{turned:false,lines:upright}:{turned:true,lines:words.map(list=>wrapWords(list,TURNED_LENGTH))}
}
