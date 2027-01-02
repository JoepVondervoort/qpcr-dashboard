import {countText,excludedGroups,includeWells,type ExclusionChange,type Exclusions} from './excludedWells'
import type {WellRow} from './plateCheck'

type Props={rows:WellRow[];saved:Exclusions;nameOf:(row:WellRow)=>string;busy:boolean;onSave:(change:ExclusionChange)=>void}

/** Every excluded well of a run with its reason, so that nothing is left out unnoticed and each choice can be undone. */
export function ExcludedWells({rows,saved,nameOf,busy,onSave}:Props) {
 const groups=excludedGroups(rows,saved,nameOf),all=groups.flatMap(group=>group.rows)
 if(!groups.length)return null
 return <details className="excluded-wells"><summary>{countText(all)} excluded from the calculation</summary>
  <ul>{groups.map(group=><li key={group.key}><span><strong>{group.title}</strong> {group.wells} · {group.reason}</span>
   <button type="button" className="text-button" disabled={busy} aria-label={`Include ${group.title} again`} onClick={()=>onSave(includeWells(saved,group.rows))}>Include again</button></li>)}</ul>
  {groups.length>1&&<button type="button" className="quiet-button" disabled={busy} onClick={()=>onSave(includeWells(saved,all))}>Include all {countText(all)} again</button>}
 </details>
}
