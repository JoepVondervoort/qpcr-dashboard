import {countText,type WellMeasurement} from './excludedWells'
import type {GeneNotice} from './wellSignal'

const FIRST=4,NAMED=6
/** Where wells can be excluded: the wells without a Ct that a message is about, and what its button does. */
export type NoticeExclusion={wellsOf:(notice:GeneNotice)=>WellMeasurement[];busy:boolean;onExclude:(wells:WellMeasurement[])=>void}
type Actions={onGene:(assay:string)=>void;onCulture:(key:string)=>void;exclusion?:NoticeExclusion}

const Links=({items}:{items:{key:string;name:string;after?:string;onClick:()=>void}[]})=><>{items.map((item,index)=><span key={item.key}>{index>0?', ':''}<button type="button" className="text-button" onClick={item.onClick}>{item.name}</button>{item.after}</span>)}</>

function Notice({notice,onGene,onCulture,exclusion}:{notice:GeneNotice}&Actions) {
 const {genes,cultures}=notice,rest=cultures.length-NAMED,empty=exclusion?.wellsOf(notice)??[]
 return <li><strong>{notice.title}</strong>{' '}
  {genes.length>1&&<><Links items={genes.map(gene=>({key:gene.assay,name:gene.assay,after:` (${gene.count})`,onClick:()=>onGene(gene.assay)}))}/>. </>}
  {cultures.length>0&&<><Links items={cultures.slice(0,NAMED).map(culture=>({...culture,onClick:()=>onCulture(culture.key)}))}/>{rest>0?` and ${rest} more. `:'. '}</>}
  {notice.detail}
  {genes.length===1&&<> <Links items={[{key:genes[0].assay,name:`Show ${genes[0].assay} on the plate`,onClick:()=>onGene(genes[0].assay)}]}/></>}
  {exclusion&&empty.length>0&&<> <button type="button" className="quiet-button notice-action" disabled={exclusion.busy} aria-label={`Exclude ${countText(empty)} of ${notice.empty?.assay} without a Ct`} onClick={()=>exclusion.onExclude(empty)}>Exclude these {countText(empty)}</button></>}</li>
}

/** One message per problem, instead of the same warning at every condition. */
export function GeneNotices({notices,...actions}:{notices:GeneNotice[]}&Actions) {
 if(!notices.length)return null
 const list=(items:GeneNotice[])=><ul>{items.map(notice=><Notice key={notice.key} notice={notice} {...actions}/>)}</ul>
 const more=notices.slice(FIRST)
 return <section className="gene-notices" aria-label="Genes to look at">{list(notices.slice(0,FIRST))}
  {more.length>0&&<details><summary>{more.length} more gene{more.length===1?'':'s'} without a Ct in every culture</summary>{list(more)}</details>}</section>
}
