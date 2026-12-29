import {useState,type ReactNode} from 'react'

type Option={value:string;label:string;disabled?:boolean}
export type FactorGroup={label:string;options:string[];value:string[]|null;set:(update:(current:string[]|null)=>string[]|null)=>void}
type Props={runs:Option[];run:string;onRun:(value:string)=>void;series:Option[];serie:string;onSeries:(value:string)=>void;times:Option[];time:string;onTime:(value:string)=>void
 factors:FactorGroup[];genes:string[];selectedGenes:string[];onGenes:(update:(current:string[]|null)=>string[]|null)=>void
 cultures:number;hasFilters:boolean;onReset:()=>void;onEditSamples:()=>void
 /** View options and mode, at the end of the same row. */
 children?:ReactNode}

const toggled=(current:string[]|null,all:string[],value:string,on:boolean)=>on?[...(current??all),value]:(current??all).filter(item=>item!==value)

function Pick({label,name,all,options,value,onChange}:{label:string;name:string;all:string;options:Option[];value:string;onChange:(value:string)=>void}) {
 return <label>{label}<select aria-label={name} value={value} onChange={event=>onChange(event.target.value)}><option value="all">{all}</option>{options.map(option=><option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}</select></label>
}

/** One row of filters. A filter with nothing to choose is not shown. */
export function DashboardFilters(p:Props) {
 const [open,setOpen]=useState(false)
 const chosen=p.factors.filter(group=>group.value!==null).length+Number(p.selectedGenes.length!==p.genes.length)
 return <section className="dashboard-toolbar" aria-label="Dashboard filters">
  <div className="primary-filters">
   {p.runs.length>1&&<Pick label="Run" name="Dashboard run filter" all="All runs" options={p.runs} value={p.run} onChange={p.onRun}/>}
   <Pick label="Condition" name="Condition series" all="All conditions" options={p.series} value={p.serie} onChange={p.onSeries}/>
   {p.times.length>0&&<Pick label="Time" name="Experimental time filter" all="All times" options={p.times} value={p.time} onChange={p.onTime}/>}
   <button className="quiet-button more-filters" aria-expanded={open} aria-controls="dashboard-extra-filters" onClick={()=>setOpen(!open)}>More filters{chosen>0&&<span className="active-filter-count">{chosen}</span>}<span aria-hidden="true">{open?'−':'+'}</span></button>
   <div className="filter-scope"><span>{p.cultures} culture{p.cultures===1?'':'s'}</span>{p.hasFilters&&<button className="text-button" onClick={p.onReset}>Reset filters</button>}</div>
   <div className="view-toolbar-actions">{p.children}</div>
  </div>
  <div className="extended-filters" id="dashboard-extra-filters" hidden={!open}>
   {p.factors.map(group=><div className="factor-group" key={group.label}><span>{group.label}</span><div role="group" aria-label={`${group.label} filter buttons`}><button className="filter-chip" aria-pressed={group.value===null} onClick={()=>group.set(()=>null)}>All</button>{group.options.map(value=><button className="filter-chip" key={value} aria-pressed={group.value===null||group.value.includes(value)} onClick={()=>group.set(current=>current===null?[value]:toggled(current,group.options,value,!current.includes(value)))}>{value}</button>)}</div></div>)}
   <details className="assay-filter"><summary>Genes · {p.selectedGenes.length}/{p.genes.length}</summary><div><button className="quiet-button" onClick={()=>p.onGenes(()=>null)}>Select all</button><button className="quiet-button" onClick={()=>p.onGenes(()=>[])}>Clear</button>{p.genes.map(gene=><label key={gene}><input type="checkbox" aria-label={`Show gene ${gene}`} checked={p.selectedGenes.includes(gene)} onChange={event=>{const on=event.target.checked;p.onGenes(current=>toggled(current,p.genes,gene,on))}}/>{gene}</label>)}</div></details>
   <button className="text-button edit-labels" onClick={p.onEditSamples}>Edit sample labels</button>
   <p>Filters change the view; saved results stay the same.</p>
  </div>
 </section>
}
