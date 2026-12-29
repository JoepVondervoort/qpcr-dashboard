/** One condition with the control that defines its 1×; control is empty for raw Ct. */
export type Compared={label:string;control:string;isControl:boolean}

const natural=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'})

/** A control stands before the conditions compared with it, so each comparison reads from left to right. */
export function comparisonOrder<T extends Compared>(items:T[]):T[] {
 return [...items].sort((a,b)=>natural(a.control,b.control)||Number(b.isControl)-Number(a.isControl)||natural(a.label,b.label))
}

/** Conditions in one figure have different controls. */
export const OWN_CONTROL='own control'

/** What a shared axis or legend calls the control: its name, or "own control" when conditions have different ones. */
export function controlTitle(controls:string[]):string {
 const names=[...new Set(controls.filter(Boolean))]
 return names.length>1?OWN_CONTROL:names[0]??'control'
}
