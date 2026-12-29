import {legendGradient,legendTicks} from './heatmapLayout'

/** The color bar of a fold-change heatmap: labels stand at their own place, because the steps are not all equal. */
export function FoldLegend({limit}:{limit:number}) {
 return <figure className="heat-legend fold-legend" aria-label={`Fold-change color scale, log2, up to ${2**limit}× either way`}><figcaption>Fold change vs control</figcaption>
  <i style={{background:legendGradient(limit)}}/><span>{legendTicks(limit).map(tick=><span key={tick.log2} style={{left:`${tick.position}%`}}>{tick.label}</span>)}</span></figure>
}
