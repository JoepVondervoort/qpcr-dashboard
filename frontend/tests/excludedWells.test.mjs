import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const wells=await loadTs('excludedWells'),{wellRows}=await loadTs('plateCheck'),plots=await loadTs('plotData')

const SAVED={'other:A9':'bubble'}
const picked=(...names)=>names.map(well=>({id:`r:${well}`,well}))

test('excluding wells keeps the earlier exclusions and says which wells and why',()=>{
 const before=structuredClone(SAVED),change=wells.excludeWells(SAVED,picked('M7','M8'),' mastermix only ')
 assert.deepEqual(change.exclusions,{'other:A9':'bubble','r:M7':'mastermix only','r:M8':'mastermix only'})
 assert.equal(change.note,'Excluded 2 wells (M7, M8): mastermix only')
 assert.deepEqual(SAVED,before)
 const one=wells.excludeWells({},picked('M7'),'No Ct')
 assert.match(one.message,/^1 well excluded: M7\./)
})
test('a long list of wells is shortened in the message, never in the audit note',()=>{
 const many=picked(...Array.from({length:20},(_,index)=>`A${index+1}`)),change=wells.excludeWells({},many,'No Ct')
 assert.match(change.note,/A20/);assert.doesNotMatch(change.message,/A20/);assert.match(change.message,/and \d+ more/)
})
test('a well with two genes is named once and both measurements are excluded',()=>{
 const change=wells.excludeWells({},[{id:'r:A1:G',well:'A1'},{id:'r:A1:T',well:'A1'}],'bubble')
 assert.equal(Object.keys(change.exclusions).length,2);assert.match(change.note,/^Excluded 1 well \(A1\)/)
})
test('including wells again removes only those',()=>{
 const change=wells.includeWells({...SAVED,'r:M7':'No Ct'},picked('M7'))
 assert.deepEqual(change.exclusions,SAVED);assert.equal(change.note,'Included 1 well again (M7).')
})

const record=(well,sample,assay,ct,extra={})=>({run_id:'r',run_name:'Run',sample,assay,ct,well,status:ct==null?'undetermined':'detected',omit:false,measurement_id:`r:${well}:${assay}`,...extra})
const RECORDS=[record('A1','a.1','GAPDH',20),record('A2','a.1','GAPDH',null),record('A3','a.2','GAPDH',null),record('A4','a.2','GAPDH',null),record('A5','a.2','TG',null),record('A6','H2O','GAPDH',null),
 record('A7','a.2','GAPDH',null,{omit:true})]
const annotations=Object.fromEntries([['a.1','biological'],['a.2','biological'],['H2O','technical_control']].map(([name,role])=>[plots.sampleKey('r',name),{...plots.suggestedMetadata(name),role}]))
const rowsWith=exclusions=>wellRows(RECORDS,annotations,exclusions)

test('the wells without a Ct of the named cultures are found for one gene',()=>{
 const keys=[plots.sampleKey('r','a.2')]
 assert.deepEqual(wells.emptyWells(rowsWith({}),keys,'GAPDH').map(row=>row.well),['A3','A4','A7'])
 assert.deepEqual(wells.emptyWells(rowsWith({'r:A3:GAPDH':'No Ct'}),keys,'GAPDH').map(row=>row.well),['A4','A7'])
})
test('only wells of cultures can be picked, not controls or wells that the instrument left out',()=>{
 const saved={'r:A3:GAPDH':'No Ct'}
 assert.deepEqual(rowsWith(saved).filter(row=>wells.canPick(row,saved)).map(row=>row.well),['A1','A2','A3','A4','A5'])
})
test('the reason is only filled in when none of the wells has a Ct',()=>{
 const rows=rowsWith({})
 assert.equal(wells.suggestedReason(rows.filter(row=>['A3','A4'].includes(row.well))),'No Ct')
 assert.equal(wells.suggestedReason(rows.filter(row=>['A1','A3'].includes(row.well))),'')
 assert.equal(wells.suggestedReason([]),'')
})
test('dragging picks a rectangle, and starting on a picked well lets go of one',()=>{
 const all=new Set(['A1','A2','B1','B2']),start=wells.startDrag(['C5'],'A1')
 assert.deepEqual(wells.dragged(start,'A1',all),['C5','A1'])
 assert.deepEqual(wells.dragged(start,'B3',all),['C5','A1','A2','B1','B2'])
 // Dragging back gives up what the rectangle no longer covers.
 assert.deepEqual(wells.dragged(start,'A2',all),['C5','A1','A2'])
 assert.deepEqual(wells.dragged(wells.startDrag(['C5','A1','A2'],'A1'),'A2',all),['C5'])
})
test('excluded wells are listed per culture, gene and reason, so that each can be undone',()=>{
 const saved={'r:A3:GAPDH':'No Ct','r:A4:GAPDH':'No Ct','r:A1:GAPDH':'bubble','other:Z':'gone'}
 const groups=wells.excludedGroups(rowsWith(saved),saved,row=>row.sample)
 assert.deepEqual(groups.map(({title,wells:range,reason})=>[title,range,reason]),[['a.1: GAPDH','A1','bubble'],['a.2: GAPDH','A3–A4','No Ct']])
 assert.deepEqual(groups[1].rows.map(row=>row.id),['r:A3:GAPDH','r:A4:GAPDH'])
})

test('the same well on two plates counts twice and is named with its plate',()=>{
 const both=[{id:'1',well:'A1',plate:'P1'},{id:'2',well:'A1',plate:'P2'}],change=wells.excludeWells({},both,'No Ct')
 assert.equal(wells.countText(both),'2 wells');assert.equal(change.note,'Excluded 2 wells (P1 A1, P2 A1): No Ct')
 assert.match(wells.includeWells(change.exclusions,both).note,/^Included 2 wells again \(P1 A1, P2 A1\)/)
 // On one plate its name adds nothing.
 assert.equal(wells.excludeWells({},[both[0]],'No Ct').note,'Excluded 1 well (A1): No Ct')
})
test('wells on two plates are two entries that can be told apart',()=>{
 const records=['P1','P2'].map(plate=>record('A1','a.1','GAPDH',20,{plate,measurement_id:plate})),saved={P1:'bubble',P2:'bubble'}
 assert.deepEqual(wells.excludedGroups(wellRows(records,annotations,saved),saved,row=>row.sample).map(group=>group.title),['a.1: GAPDH (P1)','a.1: GAPDH (P2)'])
})
test('a culture that the instrument left out can be decided on too, and the reason of the scientist is shown',()=>{
 const records=['A1','A2'].map(well=>record(well,'a.1','GAPDH',20,{omit:true})),keys=[plots.sampleKey('r','a.1')],rows=saved=>wellRows(records,annotations,saved)
 assert.deepEqual(wells.emptyWells(rows({}),keys,'GAPDH').map(row=>row.well),['A1','A2'])
 assert.deepEqual(wells.emptyWells(rows({'r:A1:GAPDH':'No Ct'}),keys,'GAPDH').map(row=>row.well),['A2'])
 assert.deepEqual(rows({'r:A1:GAPDH':'bubble'}).map(row=>[row.excluded,row.omitted]),[['bubble',false],['Omitted by the instrument',true]])
})
test('typed changes are kept apart from what is saved, so that saving them never undoes a later exclusion',()=>{
 const edits={a:'outlier',b:''}
 assert.deepEqual(wells.withEdits({b:'bubble',c:'No Ct'},edits),{a:'outlier',c:'No Ct'})
 // c was included again in the meantime and d was excluded: both stay as they are.
 assert.deepEqual(wells.withEdits({b:'bubble',d:'No Ct'},edits),{a:'outlier',d:'No Ct'})
 assert.deepEqual(wells.withEdits({b:'bubble'},null),{b:'bubble'})
})
