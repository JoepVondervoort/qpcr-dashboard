function niceStep(span:number,target:number):number {
 const base=10**Math.floor(Math.log10(Math.max(span,1e-9)/target))
 return [1,2,5,10].map(factor=>factor*base).find(step=>span/step<=target)??10*base
}
/** Round values between two limits, about as many as asked for. */
export function ticks(low:number,high:number,target=6):number[] {
 const step=niceStep(high-low,target),start=Math.ceil(low/step-1e-9)*step
 return Array.from({length:Math.floor((high-start)/step+1e-9)+1},(_,i)=>Number((start+i*step).toFixed(6)))
}

/** Approximate width of sans-serif text in SVG user units. */
export const textWidth=(text:string,size:number)=>text.length*size*.56
/** Text cut to a width, with an ellipsis; the full text belongs in a title. */
export function clip(text:string,width:number,size:number):string {
 if(textWidth(text,size)<=width)return text
 return `${text.slice(0,Math.max(1,Math.floor(width/(size*.56))-1))}…`
}
