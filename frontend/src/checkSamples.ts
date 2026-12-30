/** Check samples: conditions with their cultures, and the plates on which their wells lie. */
import type {SampleMetadata} from './types'
import type {SampleCard,WellRow} from './plateCheck'
import {concentrationLabel,withConcentration} from './concentrations'
import {cultureNumbers,distinctLabels} from './cultureOverview'
import {analysisGroup} from './plotData'
import {withoutPrefix} from './sampleNames'
import {treatmentLabel,type SetupGroup,type SetupSample} from './setupSamples'

/** `edited`: this culture's own treatment or dose, when an individual correction made it differ from its condition. */
export type Culture={key:string;number:string;short:string;name:string;edited:string;condition:string;fill:string|undefined;card:SampleCard}
export type CheckCondition={key:string;group:SetupGroup;label:string;mixed:{treatment:boolean;dose:boolean};fill:string|undefined;cultures:Culture[]}
type MetadataOf=(sample:SetupSample)=>SampleMetadata
const natural=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'})
const differs=(values:unknown[])=>new Set(values).size>1
/** The metadata with the dose as it is now in the name, also while the change is not saved yet. */
const current=(metadata:SampleMetadata):SampleMetadata=>({...metadata,condition:withConcentration(metadata.condition,metadata.concentration_nm),series:withConcentration(metadata.series,metadata.concentration_nm)})

/** One entry per condition as grouped now, each with its cultures in order. Wells without a name have no culture. */
export function checkConditions(groups:SetupGroup[],cards:SampleCard[],fillOf:(group:string)=>string|undefined,prefix:string,metadataOf:MetadataOf=sample=>sample.metadata):CheckCondition[] {
 const byKey=new Map(cards.map(card=>[card.key,card])),shown=groups.map(group=>({group,samples:group.samples.filter(sample=>byKey.has(sample.key))})).filter(({samples})=>samples.length>0)
 const everyone=shown.flatMap(({samples})=>samples),items=everyone.map(sample=>{const metadata=current(metadataOf(sample));return {group:analysisGroup(metadata),metadata}})
 const names=distinctLabels(items,prefix),labels=new Map(everyone.map((sample,index)=>[sample.key,names[index]]))
 return shown.map(({group,samples})=>{
  const mixed={treatment:differs(samples.map(sample=>treatmentLabel(metadataOf(sample),prefix))),dose:differs(samples.map(sample=>metadataOf(sample).concentration_nm??null))}
  const own=(sample:SetupSample)=>{const metadata=metadataOf(sample);return [mixed.treatment?treatmentLabel(metadata,prefix):'',mixed.dose?metadata.concentration_nm==null?'no dose':concentrationLabel(metadata.concentration_nm):''].filter(Boolean).join(' ')}
  const numbers=cultureNumbers(samples.map(sample=>({key:sample.key,replicate:metadataOf(sample).replicate}))),fill=fillOf(byKey.get(samples[0].key)!.group)
  const cultures=samples.map((sample):Culture=>{const number=numbers.get(sample.key)!
   return {key:sample.key,number,short:withoutPrefix(sample.name,prefix),name:`${labels.get(sample.key)} · culture ${number}`,edited:own(sample),condition:group.key,fill,card:byKey.get(sample.key)!}})
  return {key:group.key,group,label:labels.get(samples[0].key)!,mixed,fill,cultures:cultures.sort((a,b)=>natural(a.number,b.number)||natural(a.short,b.short))}
 })
}

export type PlatePlace={key:string;plate:string|null;label:string}
const placeKey=(row:Pick<WellRow,'plate'>)=>JSON.stringify(row.plate)

/** The plates of one run; a run that is one plate is called by the name of the run. */
export const platePlaces=(rows:Pick<WellRow,'runName'|'plate'>[]):PlatePlace[]=>
 [...new Map(rows.map(row=>[placeKey(row),row])).entries()].map(([key,row])=>({key,plate:row.plate,label:row.plate??row.runName}))
/** The plate to show for a culture or gene: the one that is open when it has such wells, else the first that has. */
export function placeWith<T extends Pick<WellRow,'plate'>>(places:PlatePlace[],rows:T[],matches:(row:T)=>boolean,open:string|null):string|null {
 const keys=new Set(rows.filter(matches).map(placeKey))
 return open!==null&&keys.has(open)?open:places.find(place=>keys.has(place.key))?.key??open
}
export const onPlace=<T extends Pick<WellRow,'plate'>>(rows:T[],place:PlatePlace|undefined):T[]=>rows.filter(row=>place!==undefined&&placeKey(row)===place.key)
