import {useRef,useState,type ReactNode,type Ref} from 'react'
import {saveFile} from './download'
import {copyText,pngFile,standaloneSvg} from './figureExport'
import {figureFrame,type FigureTheme} from './figureTheme'

/** Files and legend text of one stability figure. The figure is drawn again at the printed width, so its text keeps the promised size. */
export function StabilityExport({name,label,legend,theme,draw,children}:{name:string;label:string;legend:string;theme:FigureTheme;draw:(width:number,ref:Ref<SVGSVGElement>)=>ReactNode;children?:ReactNode}) {
 const svg=useRef<SVGSVGElement>(null),[status,setStatus]=useState(''),[busy,setBusy]=useState(false)
 const {units,mm}=figureFrame(theme,'double')
 function file() {
  const box=svg.current?.viewBox.baseVal
  if(!svg.current||!box)throw new Error('Could not draw this figure.')
  // A figure that needs less than the full width is printed smaller, with text of the same size.
  const size={mm:Number((mm*box.width/units).toFixed(1)),width:box.width,height:box.height}
  return {size,markup:standaloneSvg(svg.current,size,{legend})}
 }
 async function run(action:()=>Promise<string>|string) {
  setBusy(true);setStatus('')
  try{setStatus(await action())}catch(error){setStatus(error instanceof Error?error.message:'Export failed.')}finally{setBusy(false)}
 }
 const saveSvg=()=>{const {markup,size}=file();saveFile(markup,'image/svg+xml;charset=utf-8',`${name}.svg`);return `SVG saved at ${size.mm} mm wide.`}
 const savePng=async()=>{const {markup,size}=file(),{blob}=await pngFile(markup,size);saveFile(blob,'image/png',`${name}-600dpi.png`);return `PNG saved: 600 dpi at ${size.mm} mm wide.`}
 return <><div className="stability-actions">
   <button className="quiet-button" disabled={busy} aria-label={`Download ${label} SVG`} onClick={()=>void run(saveSvg)}>Vector SVG</button>
   <button className="quiet-button" disabled={busy} aria-label={`Download ${label} PNG`} onClick={()=>void run(savePng)}>PNG · 600 dpi</button>
   <button className="quiet-button" disabled={busy} aria-label={`Copy legend text of ${label}`} onClick={()=>void run(()=>copyText(legend))}>Copy legend text</button>{children}
   <span role="status" className="helper-text">{status}</span></div>
  <details className="figure-notes"><summary>Legend text</summary><p className="figure-legend-text">{legend}</p></details>
  <div className="figure-export-source" hidden>{draw(units,svg)}</div></>
}
