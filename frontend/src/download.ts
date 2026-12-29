import {apiErrorMessage} from './apiErrors'
import {withoutExtension} from './plates'

/** Save text or data the browser holds as a file, without a server round trip. */
export function saveFile(content:string|Blob,type:string,name:string) {
 const url=URL.createObjectURL(new Blob([content],{type})),link=document.createElement('a')
 link.href=url;link.download=name;link.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}

/** Standalone SVG markup of a rendered figure, for a .svg file. */
export function svgMarkup(svg:SVGSVGElement):string {
 const copy=svg.cloneNode(true) as SVGSVGElement
 copy.setAttribute('xmlns','http://www.w3.org/2000/svg')
 return new XMLSerializer().serializeToString(copy)
}

export const EXCEL_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** The name of an Excel export; the date of a saved calculation tells it apart from the current results. */
export function excelName(experiment:string,savedAt?:string):string {
 const name=withoutExtension(experiment).replace(/[\\/:*?"<>|]+/g,'_').trim()||'qPCR'
 return `${name} - results${savedAt?` ${savedAt.slice(0,10)}`:''}.xlsx`
}

/** A file of the workbench, or an error with the reason why there is none. */
export async function fetchFile(url:string,request:typeof fetch=fetch):Promise<Blob> {
 const response=await request(url)
 if(!response.ok)throw new Error(apiErrorMessage(await response.json().catch(()=>null),response.status))
 return response.blob()
}

/** A file name from free text: letters, digits, dots, dashes and underscores only. */
export const fileStem=(text:string)=>text.trim().replace(/[^\w.-]+/g,'_').replace(/^_+|_+$/g,'')||'figure'
