/** Legend texts for the figures of a reference-gene stability experiment. */
import {GENORM_HETEROGENEOUS,GENORM_HOMOGENEOUS,PAIRWISE_CUTOFF,type StabilityResult} from './stability'

const listed=(names:string[])=>names.length<2?names.join(''):`${names.slice(0,-1).join(', ')} and ${names.at(-1)}`
export type StabilityLegends={spread:string;ranking:string;pairwise:string}

/** reading: how unnamed wells were divided into samples, when the export names none. */
export function stabilityLegends(result:StabilityResult,{wells,reading}:{wells:boolean;reading:string}):StabilityLegends {
 const counts=[...new Set(result.genes.map(gene=>gene.n))],one=wells?'qPCR well':'sample (the mean of its qPCR wells)'
 const n=counts.length===1?`n = ${counts[0]} ${wells?'wells':'samples'} per gene.`:`n: ${result.genes.map(gene=>`${gene.assay} ${gene.n}`).join(', ')}.`
 const source=reading?` [Check before use: ${reading}]`:'',complete=`${result.complete.length} samples measured for ${listed(result.order)}`
 return {
  spread:`Raw Ct of candidate reference genes. Each dot is one ${one}; the line is the median and the band holds the middle half. SD is the standard deviation of Ct${wells?', and includes the variation between wells of one sample':''}. ${n}${source}`,
  ranking:`geNorm stability M of candidate reference genes (Vandesompele et al., 2002) in ${complete}; a lower M is more stable. Dashed lines: ${GENORM_HOMOGENEOUS} (similar samples) and ${GENORM_HETEROGENEOUS} (mixed samples; Hellemans et al., 2007). Assumes 100% amplification efficiency.${source}`,
  pairwise:`Pairwise variation V(n/n+1) between normalization with n and with n + 1 reference genes, in ${complete}. Below ${PAIRWISE_CUTOFF} (dashed line) the extra gene adds little (Vandesompele et al., 2002).${source}`}
}
