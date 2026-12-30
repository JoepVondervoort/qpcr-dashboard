/**
 * Which qPCR wells gave a Ct, per gene and per culture, and what that means in words: one message for a gene that
 * failed, instead of the same warning at every condition.
 */
import type {SampleCard,SampleWell,WellRow} from './plateCheck'
import {isReferenceGene} from './referenceGenes'

export type Signal='signal'|'none'|'excluded'
export const signalOf=(well:Pick<SampleWell,'used'|'excluded'>):Signal=>well.excluded?'excluded':well.used?'signal':'none'
export const rowSignal=(row:Pick<WellRow,'detected'|'excluded'>):Signal=>row.excluded?'excluded':row.detected?'signal':'none'

/** One gene over all cultures: `missing` have no Ct at all, `worked` have one in most of their wells. Excluded wells are not counted, so leaving wells out never makes a gene look failed. */
export type GeneCoverage={assay:string;wells:number;signal:number;measured:number;missing:SampleCard[];worked:SampleCard[]}
export type NamedCulture={key:string;name:string}
/** What the notices need to know of the setup: the ticked reference genes and the cultures that define 1×. */
export type NoticeContext={references:string[];controls:string[];stability:boolean}
/** `genes` hardly gave a Ct at all; `cultures` are the ones a message is about. */
export type GeneNotice={key:string;title:string;detail:string;genes:{assay:string;count:string}[];cultures:NamedCulture[]}

const natural=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'})
const wellsFor=(card:SampleCard,assay:string)=>card.genes.filter(gene=>gene.assay===assay).flatMap(gene=>gene.wells)

const UNASSIGNED_ASSAY='Unassigned assay'
const mostlyUsed=(wells:SampleWell[])=>{const counted=wells.filter(well=>!well.excluded);return counted.filter(well=>well.used).length>counted.length/2}
export function geneCoverage(cards:SampleCard[]):GeneCoverage[] {
 const assays=[...new Set(cards.flatMap(card=>card.genes.map(gene=>gene.assay)))].filter(assay=>assay!==UNASSIGNED_ASSAY).sort(natural)
 return assays.map(assay=>{
  const measured=cards.map(card=>({card,wells:wellsFor(card,assay)})).filter(({wells})=>wells.length>0)
  const counted=measured.flatMap(({wells})=>wells).filter(well=>!well.excluded)
  return {assay,wells:counted.length,signal:counted.filter(well=>well.used).length,measured:measured.length,
   missing:measured.filter(({wells})=>!wells.some(well=>well.used)).map(({card})=>card),worked:measured.filter(({wells})=>mostlyUsed(wells)).map(({card})=>card)}
 })
}

/** Most wells gave no Ct. That is a failed gene only when it worked in no culture; else it may be on in some of them. */
const mostlySilent=(gene:GeneCoverage)=>gene.wells>0&&gene.signal<gene.wells/2
const hardlyWorked=(gene:GeneCoverage)=>mostlySilent(gene)&&!gene.worked.length
const workedInSome=(gene:GeneCoverage)=>mostlySilent(gene)&&gene.worked.length>0

/** A gene with a Ct in every culture shows that the cultures themselves are there. */
function proofOfSamples(coverage:GeneCoverage[],cultures:number):string {
 const complete=coverage.filter(gene=>gene.measured===cultures&&!gene.missing.length&&!mostlySilent(gene))
 const [best]=[...complete].sort((a,b)=>b.signal/b.wells-a.signal/a.wells||Number(isReferenceGene(b.assay))-Number(isReferenceGene(a.assay)))
 if(!best)return ''
 return `${best.assay} gave a Ct in ${best.signal===best.wells?`all ${best.wells} wells`:'every culture'}, so no culture is missing. `
}

/** What a problem with a reference gene means for step 2. Only what is known of the controls is said about them. */
function tickedAdvice(gene:GeneCoverage,{controls}:NoticeContext):string {
 const {assay}=gene,without=gene.missing.filter(card=>controls.includes(card.sample)).length
 const ticked=`${assay} is ticked as a reference gene${isReferenceGene(assay)?': the app suggests these by name':''}.`
 if(!controls.length)return `${ticked} Every control needs a Ct for it: check this in step 2, Choose comparisons.`
 if(without)return `${ticked} Untick it in step 2, Choose comparisons: a reference gene needs a Ct in every control, and ${without} of the ${controls.length} control cultures ${without===1?'has':'have'} none.`
 return mostlySilent(gene)?`${ticked} Every control has a Ct for it, but most wells do not. Consider unticking it in step 2, Choose comparisons.`
  :`${ticked} Every control has a Ct for it, so you can continue. These cultures get no fold change while it is ticked.`
}

const countOf=(gene:GeneCoverage)=>({assay:gene.assay,count:`${gene.signal} of ${gene.wells}`})
const NO_FOLD_CHANGE=' A culture without a Ct gets no fold change for'
const weakTitle=({assay,signal,wells}:GeneCoverage,verdict='')=>signal===0?`${assay}: no Ct in any of its ${wells} wells.`:`${assay}${verdict}: a Ct in only ${signal} of ${wells} wells.`

function referenceNotice(gene:GeneCoverage,proof:string,context:NoticeContext):GeneNotice {
 const advice=context.stability?'That is too few to judge how stable it is.':context.references.includes(gene.assay)?tickedAdvice(gene,context):`${gene.assay} is not used as a reference gene.`
 return {key:gene.assay,title:weakTitle(gene,' hardly worked'),detail:proof+advice,genes:[countOf(gene)],cultures:[]}
}

/** Weak target genes share one message: they are often simply not expressed, and there can be many of them. */
function weakTargets(genes:GeneCoverage[],proof:string,{stability}:NoticeContext):GeneNotice[] {
 if(!genes.length)return []
 const one=genes.length===1,subject=one?`${genes[0].assay} is`:'These genes are'
 return [{key:genes.map(gene=>gene.assay).join('|'),title:one?weakTitle(genes[0]):`${genes.length} genes gave a Ct in fewer than half of their wells:`,
  detail:`${proof}${subject} hardly expressed in these cultures, or the measurement failed.${stability?'':`${NO_FOLD_CHANGE} ${one?'this':'that'} gene.`}`,genes:genes.map(countOf),cultures:[]}]
}

/** A gene that worked in some cultures and not in others: the shorter, more telling list of cultures is named. */
function culturesNotice(gene:GeneCoverage,nameOf:(card:SampleCard)=>string,context:NoticeContext):GeneNotice {
 const ticked=!context.stability&&context.references.includes(gene.assay),some=workedInSome(gene),cultures=some?gene.worked:gene.missing
 const meaning=some&&!context.stability&&!isReferenceGene(gene.assay)?`It may be expressed only there, or the measurement failed in the others.${NO_FOLD_CHANGE} this gene.`:''
 return {key:gene.assay,title:some?`${gene.assay}: a Ct in most wells of only ${gene.worked.length} of ${gene.measured} cultures:`:`${gene.assay}: no usable Ct in ${gene.missing.length} of ${gene.measured} cultures.`,
  detail:ticked?tickedAdvice(gene,context):meaning,genes:some?[countOf(gene)]:[],cultures:cultures.map(card=>({key:card.key,name:nameOf(card)}))}
}

/** What needs a look: failed reference genes first, then weak target genes together, then genes that miss some cultures. */
export function geneNotices(cards:SampleCard[],nameOf:(card:SampleCard)=>string,context:NoticeContext):GeneNotice[] {
 const here={...context,controls:context.controls.filter(name=>cards.some(card=>card.sample===name))}
 const coverage=geneCoverage(cards),proof=proofOfSamples(coverage,cards.length),weak=coverage.filter(hardlyWorked)
 const isReference=(gene:GeneCoverage)=>isReferenceGene(gene.assay)||here.references.includes(gene.assay)
 return [...weak.filter(isReference).map(gene=>referenceNotice(gene,proof,here)),...weakTargets(weak.filter(gene=>!isReference(gene)),proof,here),
  ...coverage.filter(gene=>workedInSome(gene)||!hardlyWorked(gene)&&gene.missing.length>0).map(gene=>culturesNotice(gene,nameOf,here))]
}

/** Which genes to show when there are many: reference genes, then genes with a problem, then the others. */
export function geneColumns(coverage:GeneCoverage[],references:string[],limit:number):{shown:string[];total:number} {
 const isReference=(assay:string)=>isReferenceGene(assay)||references.includes(assay)
 const rank=(gene:GeneCoverage)=>(isReference(gene.assay)?0:2)+(mostlySilent(gene)||gene.missing.length>0?0:1)
 const chosen=new Set([...coverage].sort((a,b)=>rank(a)-rank(b)||natural(a.assay,b.assay)).slice(0,limit).map(gene=>gene.assay))
 const names=coverage.map(gene=>gene.assay).filter(assay=>chosen.has(assay))
 return {shown:[...names.filter(isReference),...names.filter(assay=>!isReference(assay))],total:coverage.length}
}
