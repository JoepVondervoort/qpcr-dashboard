export type StatusLevel='action'|'review'|'info'
export type StatusItem={id:'layout'|'stale'|'replicates'|'shared'|'numbered'|'qc'|'names'|'test'|'draft'|'confounded'|'roles';level:StatusLevel;text:string}
export type DashboardStatus={level:StatusLevel|'ok';headline:string;items:StatusItem[]}
export type StatusInput={staleCount:number;/** Whether that is because of a dose or time with a comma. */misreadNumbers?:boolean;resultCount:number;qcFindings:number;nameChecks?:number;/** Why there are no p-values yet, while there are comparisons to test. */pValues?:'question'|'recalculate';draftDirty:boolean;confounded:boolean;mixedRoles:string[];layout?:{blocking:number;unnamedWells:number;/** The figures already use the sample numbers read from the plate. */read?:boolean}
 /** What unconfirmed replicates were read as, for example "3 cultures × 4 qPCR wells". */
 replicates?:string
 /** Shared names that could be split into cultures but were not. */
 sharedNames?:number
 /** The workbench numbered samples that had no name. */
 numbered?:boolean}

const rank:Record<StatusLevel,number>={action:0,review:1,info:2}
const plural=(count:number,word:string)=>`${count} ${word}${count===1?'':'s'}`

/** Single source of truth for what the dashboard asks the scientist to check, most urgent first. */
export function dashboardStatus(input:StatusInput):DashboardStatus {
 const layout:NonNullable<StatusInput['layout']>=input.layout??{blocking:0,unnamedWells:0},shared=input.sharedNames??0
 const candidates:(StatusItem|false)[]=[
  layout.blocking>0&&{id:'layout',level:'action',text:`Plate layout needed: ${plural(layout.blocking,'sample name')} cover${layout.blocking===1?'s':''} more wells than one sample's replicates`},
  !layout.blocking&&layout.unnamedWells>0&&{id:'layout',level:'review',text:layout.read?`${plural(layout.unnamedWells,'well')} without a sample name: the figures use the sample numbers read from the plate`:`${plural(layout.unnamedWells,'well')} with a gene but no sample name are left out of the analysis`},
  input.staleCount>0&&{id:'stale',level:'action',text:input.misreadNumbers?'Results are out of date: an earlier version may have misread a number with a comma in a sample name (0,5 nM as 5 nM, or 0,5 h as 5 hours). Check the doses and time points in step 1, then calculate again':input.staleCount>=input.resultCount?'Results are out of date: samples, design or QC changed after they were calculated':`${input.staleCount} of ${input.resultCount} results are out of date`},
  Boolean(input.replicates)&&{id:'replicates',level:'review',text:`Replicates were read from the plate: ${input.replicates}. Is this right?`},
  !input.replicates&&input.pValues==='question'&&{id:'replicates',level:'review',text:'P-values wait for one answer: what do your replicates share?'},
  !input.staleCount&&input.pValues==='recalculate'&&{id:'test',level:'review',text:'P-values need a new calculation: these results were made before your answer about the replicates'},
  shared>0&&{id:'shared',level:'review',text:`${plural(shared,'sample name')} may cover several cultures`},
  Boolean(input.numbered)&&{id:'numbered',level:'review',text:'The workbench numbered the samples, because the file has no sample names'},
  input.qcFindings>0&&{id:'qc',level:'review',text:`${plural(input.qcFindings,'QC finding')} to review`},
  (input.nameChecks??0)>0&&{id:'names',level:'review',text:`${plural(input.nameChecks!,'sample name')} need${input.nameChecks===1?'s':''} a check: time points, doses, conditions or replicate numbers`},
  input.draftDirty&&{id:'draft',level:'info',text:'Setup changes that are not calculated yet'},
  input.confounded&&{id:'confounded',level:'info',text:'Conditions were measured on separate runs; differences may include run effects'},
  input.mixedRoles.length>0&&{id:'roles',level:'info',text:`Used as a reference gene in some runs only: ${input.mixedRoles.join(', ')}`},
 ]
 const items=candidates.filter((item):item is StatusItem=>Boolean(item)).sort((a,b)=>rank[a.level]-rank[b.level])
 return items.length?{level:items[0].level,headline:`${items.length} thing${items.length===1?'':'s'} to check`,items}:{level:'ok',headline:'Nothing to check',items:[]}
}
