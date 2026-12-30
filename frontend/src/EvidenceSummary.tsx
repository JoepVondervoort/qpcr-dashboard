import {ALPHA_TEXT,TEST_NAME,sharedReason} from './significance'
import {formatP} from './statisticsText'
import type {Evidence} from './resultEvidence'

const count=(n:number,word:string)=>`${n} ${word}${n===1?'':'s'}`

function headline(evidence:Evidence[]):string {
 const tested=evidence.filter(entry=>entry.p!=null&&entry.status!=='historical')
 if(!tested.length)return evidence.some(entry=>entry.status==='historical')?'P-values are out of date: recalculate':evidence.some(entry=>entry.status==='waiting')?'No p-values yet':'No p-values'
 const tests=[...new Set(tested.map(entry=>TEST_NAME[entry.method]??entry.method))].join(', ')
 return `${tests}: ${tested.filter(entry=>entry.status==='significant').length} of ${count(evidence.length,'comparison')} with ${ALPHA_TEXT}`
}

const MEANING:Record<Evidence['status'],string>={significant:'Differs from the control',not_significant:'No clear difference from the control',waiting:'Waits for you',not_tested:'Not tested',historical:'Out of date: recalculate'}

/** The p-values behind one figure, or the reason why there are none. */
export function EvidenceSummary({evidence}:{evidence:Evidence[]}) {
 if(!evidence.length)return null
 // One reason for every comparison is said at once; different ones stand in the table.
 const missing=evidence.filter(entry=>entry.p==null&&entry.status!=='historical'),reasons=[...new Set(missing.map(entry=>entry.reason))]
 const shared=missing.length===evidence.length&&reasons.length===1?reasons[0]:''
 const common=sharedReason(evidence.filter(entry=>entry.p!=null).map(entry=>entry.reason))
 return <>{shared&&<p className="figure-coverage-note" data-no-p-value="true"><strong>{headline(evidence)}.</strong> {shared}</p>}
  {!shared&&<details className="figure-comparisons"><summary>{headline(evidence)}</summary>
   <p>Filters do not rerun a test. A p-value stands in the figure only when the result is up to date and all cultures of the condition are shown.{common&&` ${common}`}</p>
   <div className="results-table-wrap"><table><thead><tr><th>Condition</th><th>n / control n</th><th>Adjusted p</th><th>Result</th></tr></thead><tbody>{evidence.map(entry=><tr key={`${entry.run}:${entry.condition}`}><td>{entry.condition}</td><td>{entry.n} / {entry.controlN}</td><td>{formatP(entry.status==='historical'?null:entry.p)}</td><td>{MEANING[entry.status]}{entry.partial?' · not all its cultures are shown; the test uses all of them':entry.crowded?' · another condition stands at the same place, so the figure has no mark':''}{entry.reason!==common&&<small>{entry.reason}</small>}</td></tr>)}</tbody></table></div></details>}</>
}
