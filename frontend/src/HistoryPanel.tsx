import type {Run} from './types'
import {ExcelDownload} from './ExcelDownload'
import {TEST_NAME} from './significance'
import {groupAnalysisVersions,type VersionEntry} from './historyGroups'

const runLabel=(runs:Run[],id:string)=>runs.find(run=>run.id===id)?.name??id

/** Saved calculations, one row per calculation; expand a row to open or download a single gene. */
export function HistoryPanel({experiment,versions,runs,exportPath,latestCsv,onOpen}:{experiment:string;versions:VersionEntry[];runs:Run[];exportPath:string;latestCsv?:{href:string;label:string};onOpen:(entry:VersionEntry)=>void}) {
 const groups=groupAnalysisVersions(versions)
 return <section className="panel history-panel">
  <div className="section-heading"><div><h3>Saved calculations</h3><p>Every calculation is kept. Open a gene to view that snapshot on the Overview; recalculating creates a new row.</p></div>{latestCsv&&<a href={latestCsv.href}>{latestCsv.label}</a>}</div>
  {!groups.length?<p>No saved calculations yet.</p>:<div className="results-table-wrap"><table className="history-table"><thead><tr><th>Saved</th><th>Run</th><th>Genes</th><th>Settings</th><th>Statistics</th><th>File</th></tr></thead><tbody>
   {groups.map(group=><tr key={group.key}>
    <td><time dateTime={group.created_at}>{new Date(group.created_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</time></td>
    <td>{runLabel(runs,group.run_id)}</td>
    <td><details><summary>{group.entries.length===1?group.entries[0].result.target_assay:`${group.entries.length} genes`}</summary><ul className="history-genes">{group.entries.map(entry=><li key={entry.id}><button className="text-button" onClick={()=>onOpen(entry)}>{entry.result.target_assay}</button><a href={`${exportPath}/analyses/${entry.id}/export.json`} aria-label={`Download ${entry.result.target_assay} results and settings as JSON`}>JSON</a></li>)}</ul></details></td>
    <td>Reference genes {group.references.join(', ')||'—'} · {group.baselineCount} control culture{group.baselineCount===1?'':'s'}</td>
    <td>{TEST_NAME[group.method]??(group.method==='descriptive'?'No test':group.method)}</td>
    <td><ExcelDownload path={exportPath} experiment={experiment} calculation={{key:group.key,savedAt:group.created_at}} label="Excel" className="text-button" ariaLabel={`Download the calculation of ${group.created_at.slice(0,10)} ${group.created_at.slice(11,16)} UTC as Excel`}/></td>
   </tr>)}
  </tbody></table></div>}
 </section>
}
