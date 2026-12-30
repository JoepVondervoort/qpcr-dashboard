/** Saving a drawn figure: SVG at its printed size, or a PNG with that size and 600 dpi written into it. */
import {EXPORT_FONT} from './figureTheme'
import {pngWithDpi} from './figureLayout'

export type PrintSize={/** Printed width in millimetres. */mm:number;/** Drawing size in SVG units. */width:number;height:number}
const DPI=600,MM_PER_INCH=25.4

/** A standalone file: fonts every reader has, the printed size, and optionally how the figure was made. */
export function standaloneSvg(svg:SVGSVGElement,{mm,width,height}:PrintSize,metadata?:unknown):string {
 const copy=svg.cloneNode(true) as SVGSVGElement
 copy.setAttribute('xmlns','http://www.w3.org/2000/svg')
 copy.removeAttribute('font-family')
 copy.style.transform='none';copy.style.fontFamily=EXPORT_FONT;copy.style.maxWidth='';copy.style.height=''
 copy.setAttribute('width',`${mm}mm`);copy.setAttribute('height',`${height/width*mm}mm`)
 if(metadata!==undefined){const node=document.createElementNS('http://www.w3.org/2000/svg','metadata');node.textContent=JSON.stringify(metadata);copy.prepend(node)}
 return new XMLSerializer().serializeToString(copy)
}

function picture(markup:string):Promise<HTMLImageElement> {
 const url=URL.createObjectURL(new Blob([markup],{type:'image/svg+xml;charset=utf-8'})),image=new Image()
 return new Promise<HTMLImageElement>((resolve,reject)=>{image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('Could not render this figure.'));image.src=url}).finally(()=>URL.revokeObjectURL(url))
}

export async function pngFile(markup:string,{mm,width,height}:PrintSize):Promise<{blob:Blob;pixels:[number,number]}> {
 const image=await picture(markup),canvas=document.createElement('canvas')
 canvas.width=Math.round(mm/MM_PER_INCH*DPI);canvas.height=Math.round(canvas.width*height/width)
 const context=canvas.getContext('2d');if(!context)throw new Error('Image export is unavailable in this browser.')
 context.fillStyle='white';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height)
 const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Could not export PNG.')),'image/png'))
 const png=pngWithDpi(new Uint8Array(await blob.arrayBuffer()),DPI)
 return {blob:new Blob([png.buffer as ArrayBuffer],{type:'image/png'}),pixels:[canvas.width,canvas.height]}
}

/** Copy text, and say honestly when the browser does not allow it. */
export async function copyText(text:string):Promise<string> {
 try{await navigator.clipboard.writeText(text);return 'Legend text copied.'}
 catch{return 'This browser does not allow copying. Open the legend text below the figure and select it there.'}
}
