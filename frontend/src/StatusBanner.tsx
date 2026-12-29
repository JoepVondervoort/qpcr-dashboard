import {useState,type ReactNode} from 'react'
import type {DashboardStatus,StatusItem} from './status'

export type StatusAction={label:string;onClick:()=>void;disabled?:boolean}
/** What the scientist can do about one check: buttons on its line, and room below it to look and correct. */
export type CheckEntry={actions:StatusAction[];content?:ReactNode}
export type CheckEntries=Partial<Record<StatusItem['id'],CheckEntry>>

function Actions({actions,primary}:{actions:StatusAction[];primary:boolean}) {
 return <>{actions.map((action,index)=><button key={action.label} className={primary&&index===0?'status-action':'quiet-button'} disabled={action.disabled} onClick={action.onClick}>{action.label}</button>)}</>
}

/** Everything that needs a look, in one line above the results: the most urgent check first, the others one click away. */
export function StatusBanner({status,entries,note}:{status:DashboardStatus;entries:CheckEntries;note?:string}) {
 const [open,setOpen]=useState(false)
 const [first]=status.items,more=status.items.length>1||Boolean(first&&entries[first.id]?.content)
 return <section className={`review-banner status-${status.level}`} aria-label="Things to check">
  <div className="checks-line"><span className="status-dot" aria-hidden="true"/>
   <p><strong>{status.headline}</strong>{!open&&first&&<span>{first.text}</span>}{!first&&note&&<span>{note}</span>}</p>
   <div className="status-actions">{!open&&first&&!entries[first.id]?.content&&<Actions actions={entries[first.id]?.actions??[]} primary/>}
    {more&&<button className={!open&&entries[first.id]?.content?'status-action':'quiet-button'} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Close':entries[first.id]?.content?'Check':'Show all'}</button>}</div></div>
  {open&&<ul className="checks-list">{status.items.map((item,index)=>{const entry=entries[item.id];return <li key={item.id} data-level={item.level} data-check={item.id}>
   <div className="checks-item"><p>{item.text}</p>{entry&&entry.actions.length>0&&<div className="status-actions"><Actions actions={entry.actions} primary={index===0}/></div>}</div>{entry?.content}</li>})}</ul>}
 </section>
}
