import {analysisStale} from './concentrations'
import {useId} from 'react'
import type {AnalysisResult} from './types'
import type {GroupResult} from './StatisticsPanel'
import {sharedPrefix,withoutPrefix} from './sampleNames'

function save(content:string,type:string,name:string){const url=URL.createObjectURL(new Blob([content],{type})),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function downloadPlot(button:HTMLButtonElement,name:string){const svg=button.closest('.diagnostic-group')?.querySelector('svg[data-probability-plot]');if(!svg)return;const copy=svg.cloneNode(true) as SVGElement;copy.setAttribute('xmlns','http://www.w3.org/2000/svg');save(new XMLSerializer().serializeToString(copy),'image/svg+xml',name+'-normal-probability.svg')}
function GroupDiagnostic({group,analysis,label,sharedSmallN}:{group:GroupResult;analysis:AnalysisResult;label:string;sharedSmallN:boolean}) {
 const plotId=useId()
 const values=analysis.samples.filter(row=>row.delta_ct!=null&&analysis.sample_groups?.[row.sample]===group.condition).map(row=>({sample:row.sample,value:row.delta_ct!}))
 const plot=group.normality.probability_plot
 const low=(values.length?Math.min(...values.map(row=>row.value)):0)-.2,high=(values.length?Math.max(...values.map(row=>row.value)):0)+.2
 const sx=(value:number)=>70+(value-low)/(high-low)*260
 const bounds=plot?{x0:Math.min(...plot.theoretical)-.2,x1:Math.max(...plot.theoretical)+.2,y0:Math.min(...plot.observed)-.2,y1:Math.max(...plot.observed)+.2}:null
 const x=(value:number)=>70+(value-bounds!.x0)/(bounds!.x1-bounds!.x0)*260
 const y=(value:number)=>205-(value-bounds!.y0)/(bounds!.y1-bounds!.y0)*160
 const fit=plot&&bounds?[{x:bounds.x0,y:plot.slope*bounds.x0+plot.intercept},{x:bounds.x1,y:plot.slope*bounds.x1+plot.intercept}]:[]
 return <article className="diagnostic-group"><h5 title={group.condition}>{label}{group.is_baseline&&group.condition.toLowerCase()!=='baseline'?' · baseline':''}</h5><p>Biological n = {group.n}{group.incomplete_n>0&&` · ${group.incomplete_n} incomplete`}</p>
 {values.length?<svg viewBox="0 0 360 120" role="img" aria-label={`${group.condition} biological Delta Ct distribution`} style={{fontFamily:'Arial, sans-serif',background:'white'}}><title>Biological sample ΔCt distribution · {group.condition}</title><line x1="70" x2="330" y1="70" y2="70" stroke="#71868d"/>{[0,.5,1].map(f=>{const value=low+(high-low)*f;return <g key={f}><line x1={sx(value)} x2={sx(value)} y1="70" y2="75" stroke="#71868d"/><text x={sx(value)} y="91" textAnchor="middle" fontSize="12" fill="#344e58">{value.toFixed(2)}</text></g>})}{values.map((row,i)=><circle key={row.sample} cx={sx(row.value)} cy={52+(i%3)*5} r="4" fill="#167b80"><title>{row.sample}: ΔCt {row.value.toPrecision(5)}</title></circle>)}<text x="200" y="112" textAnchor="middle" fontSize="12" fill="#344e58">ΔCt · one point per biological sample</text></svg>:<p>No complete biological ΔCt values in this group.</p>}
 {plot&&bounds?<><svg data-probability-plot="true" viewBox="0 0 360 270" width="85mm" height="63.75mm" role="img" aria-label={`${group.condition} normal probability plot`} style={{fontFamily:'Arial, sans-serif',background:'white'}}><title>Normal probability plot of biological ΔCt · {group.condition}</title><desc>{JSON.stringify({analysis:analysis.analysis_id,run:analysis.run_id,assay:analysis.target_assay,condition:group.condition,diagnostic:group.normality,values})}</desc><defs><clipPath id={plotId}><rect x="70" y="45" width="260" height="160"/></clipPath></defs><rect width="360" height="270" fill="white"/><text x="70" y="23" fontSize="13" fill="#273f48">Normal probability plot · ΔCt</text><text x="70" y="39" fontSize="12" fill="#344e58">{`${analysis.target_assay} · ${group.condition}`.slice(0,42)}</text><line x1="70" x2="330" y1="205" y2="205" stroke="#71868d"/><line x1="70" x2="70" y1="45" y2="205" stroke="#71868d"/>{[0,.5,1].map(f=>{const vx=bounds.x0+(bounds.x1-bounds.x0)*f,vy=bounds.y0+(bounds.y1-bounds.y0)*f;return <g key={f}><text x={x(vx)} y="224" textAnchor="middle" fontSize="12" fill="#344e58">{vx.toFixed(1)}</text><text x="62" y={y(vy)+4} textAnchor="end" fontSize="12" fill="#344e58">{vy.toFixed(2)}</text></g>})}<g clipPath={`url(#${plotId})`}><line x1={x(fit[0].x)} x2={x(fit[1].x)} y1={y(fit[0].y)} y2={y(fit[1].y)} stroke="#b56445" strokeDasharray="4 4"/>{plot.theoretical.map((value,i)=><circle key={i} cx={x(value)} cy={y(plot.observed[i])} r="3.5" fill="#167b80"><title>Theoretical normal quantile {value.toFixed(3)}; observed ΔCt {plot.observed[i].toFixed(3)}</title></circle>)}</g><text x="200" y="249" textAnchor="middle" fontSize="12" fill="#344e58">Theoretical normal quantiles</text><text x="70" y="266" fontSize="12" fill="#344e58">n = {group.n}; Shapiro p = {group.normality.p_value?.toPrecision(3)}</text><text transform="translate(15 125) rotate(-90)" textAnchor="middle" fontSize="12" fill="#344e58">Observed ΔCt</text></svg><button className="quiet-button" onClick={event=>downloadPlot(event.currentTarget,analysis.target_assay+'-'+group.condition)}>Export probability plot SVG</button></>:sharedSmallN&&group.n<3?null:<p className="diagnostic-unavailable">{group.n<3?'Normality is not assessable with fewer than three biological observations.':group.normality.status==='not_assessable'?group.normality.reason:'Probability coordinates were not saved with this analysis. Recalculate to add the plot.'}</p>}
 {group.normality.status==='assessed'&&<p>Shapiro–Wilk: p = {group.normality.p_value?.toPrecision(4)}. {group.normality.reason}</p>}</article>
}
export function DistributionDiagnostics({analyses,currentRevision,runName}:{analyses:AnalysisResult[];currentRevision:number;runName:(run:string)=>string}) {
 return <section className="distribution-diagnostics">
  <h4>Biological distributions &amp; normality</h4>
  <p>Biological-sample ΔCt values from the saved analysis. Display filters do not change these diagnostics.</p>
  {!analyses.length&&<p>Save an expression analysis to inspect biological ΔCt distributions.</p>}
  {analyses.map(analysis=>{
   const groups=analysis.statistics?.groups??[]
   const allSmall=groups.length>0&&groups.every(group=>group.n<3)
   const prefix=sharedPrefix(groups.map(group=>group.condition)).replace(/[^_]*$/,'')
   return <details key={analysis.analysis_id??`${analysis.run_id}:${analysis.target_assay}`} open>
    <summary>{analysis.target_assay} · {runName(analysis.run_id)}{analysisStale(analysis,currentRevision)?' · out of date':''}</summary>
    {allSmall&&<p className="diagnostic-unavailable">Every condition has fewer than three biological observations, so normality cannot be assessed.</p>}
    {!analysis.statistics?<p>No group diagnostics were saved.</p>:<div className="diagnostic-grid">{groups.map(group=><GroupDiagnostic key={group.condition} group={group} analysis={analysis} label={withoutPrefix(group.condition,prefix)} sharedSmallN={allSmall}/>)}</div>}
    <button className="quiet-button" onClick={()=>save(JSON.stringify({analysis_id:analysis.analysis_id,run_id:analysis.run_id,target_assay:analysis.target_assay,context_revision:analysis.context_revision,historical:analysisStale(analysis,currentRevision),statistics:analysis.statistics},null,2),'application/json',`${analysis.target_assay}-diagnostics.json`)}>Download diagnostic data</button>
    <details className="diagnostic-methods"><summary>Method &amp; analysis details</summary><p>Technical wells are averaged within each biological sample. A large normality p-value does not establish normality. With small biological n, plots and tests have limited diagnostic power. These plots never enable inference or change the study design automatically.</p><p className="diagnostic-provenance">Analysis {analysis.analysis_id??'legacy'} · {analysis.statistics?.software??'software not recorded'}</p></details>
   </details>
  })}
 </section>
}
