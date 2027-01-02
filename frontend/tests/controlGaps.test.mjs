import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {controlGaps,stopsCalculation,geneState,coverageNotes}=await loadTs('controlGaps'),{conditionRows}=await loadTs('comparisonControls'),plots=await loadTs('plotData')

/** cultures: name -> gene -> whether its wells gave a Ct. */
function setup(cultures,excluded=[]){
 const rows=Object.entries(cultures).map(([name,genes])=>({key:name,run:'r',name,metadata:{...plots.suggestedMetadata(name),role:'biological'},
  records:Object.entries(genes).flatMap(([assay,works])=>[1,2].map(n=>({run_id:'r',sample:name,assay,well:`${name}-${assay}-${n}`,ct:works?20:null,status:works?'detected':'undetermined',omit:false,measurement_id:`${name}:${assay}:${n}`})))}))
 const conditions=conditionRows(rows,Object.fromEntries(rows.map(row=>[row.name,row.name.slice(0,-2)]))),ctrl=rows.map(row=>row.name).filter(name=>name.startsWith('ctrl'))
 const exclusions=Object.fromEntries(excluded.flatMap(([name,assay])=>[1,2].map(n=>[`${name}:${assay}:${n}`,'No Ct'])))
 return {rows,conditions,controls:{drug:ctrl,ctrl},exclusions,gaps:(references=['REF'],targets=['T'])=>controlGaps(conditions,{drug:ctrl,ctrl},references,targets,exclusions)}
}
const fine={REF:true,T:true},noRef={REF:false,T:true},noTarget={REF:true,T:false},empty={REF:false,T:false}

test('a control culture without a reference Ct stops the calculation, and its wells can be excluded',()=>{
 const [gap,...rest]=setup({'ctrl.1':noRef,'ctrl.2':fine,'ctrl.3':fine,'drug.1':fine}).gaps()
 assert.equal(rest.length,0)
 assert.deepEqual([gap.assay,gap.reference,gap.samples,gap.left,gap.total,gap.control],['REF',true,['ctrl.1'],2,3,'ctrl'])
 assert.deepEqual(gap.wells.map(well=>well.id),['ctrl.1:REF:1','ctrl.1:REF:2'])
 assert.equal(stopsCalculation(gap),true)
})
test('once they are excluded there is nothing left to decide',()=>{
 assert.deepEqual(setup({'ctrl.1':empty,'ctrl.2':fine,'ctrl.3':fine,'drug.1':fine},[['ctrl.1','REF']]).gaps(),[])
})
test('a culture without a reference Ct is one decision, also when its target failed as well',()=>{
 assert.deepEqual(setup({'ctrl.1':empty,'ctrl.2':fine,'drug.1':fine}).gaps().map(gap=>gap.assay),['REF'])
})
test('a missing target does not stop the other genes',()=>{
 const [gap]=setup({'ctrl.1':noTarget,'ctrl.2':fine,'ctrl.3':fine,'drug.1':fine}).gaps()
 assert.deepEqual([gap.assay,gap.reference,gap.left],['T',false,2]);assert.equal(stopsCalculation(gap),false)
 // A gene that is off in every control culture is a finding, not a failed well.
 assert.deepEqual(setup({'ctrl.1':noTarget,'ctrl.2':noTarget,'drug.1':fine}).gaps(),[])
})
test('when excluding would leave no control culture, that is not offered',()=>{
 const [gap]=setup({'ctrl.1':noRef,'ctrl.2':noRef,'drug.1':fine}).gaps()
 assert.equal(gap.left,0);assert.equal(stopsCalculation(gap),true)
 // Each culture lacks another reference gene: together nothing is left either.
 const split=setup({'ctrl.1':{A:false,B:true,T:true},'ctrl.2':{A:true,B:false,T:true},'drug.1':{A:true,B:true,T:true}}).gaps(['A','B'])
 assert.deepEqual(split.map(one=>[one.assay,one.left]),[['A',0],['B',0]])
})
test('a control without any culture left by exclusions stops the calculation',()=>{
 const [gap]=setup({'ctrl.1':noRef,'ctrl.2':noRef,'drug.1':fine},[['ctrl.1','REF'],['ctrl.2','REF']]).gaps()
 assert.deepEqual([gap.assay,gap.samples,gap.left,gap.wells],['REF',['ctrl.1','ctrl.2'],0,[]]);assert.equal(stopsCalculation(gap),true)
})
test('a reference gene that was not measured in a control culture has no wells to exclude',()=>{
 const [gap]=setup({'ctrl.1':{T:true},'ctrl.2':fine,'drug.1':fine}).gaps()
 assert.deepEqual([gap.assay,gap.samples,gap.wells],['REF',['ctrl.1'],[]]);assert.equal(stopsCalculation(gap),true)
})
test('conditions with the same control share one message; other controls get their own',()=>{
 const {conditions,exclusions}=setup({'ctrl.1':noRef,'ctrl.2':fine,'mock.1':noRef,'mock.2':fine,'a.1':fine,'b.1':fine,'c.1':fine})
 const ctrl=['ctrl.1','ctrl.2'],mock=['mock.1','mock.2']
 const gaps=controlGaps(conditions,{a:ctrl,b:['ctrl.2','ctrl.1'],c:mock,ctrl,mock},['REF'],['T'],exclusions)
 assert.deepEqual(gaps.map(gap=>gap.control),['ctrl','mock'])
})
test('partly excluded wells without a Ct still need a decision; wells that the instrument omitted do not count',()=>{
 const {rows}=setup({'a.1':noRef}),[first]=rows[0].records
 assert.equal(geneState(rows[0],'REF',{[first.measurement_id]:'bubble'}),'missing')
 assert.equal(geneState(rows[0],'REF',{'a.1:REF:1':'x','a.1:REF:2':'x'}),'excluded')
 assert.equal(geneState(rows[0],'OTHER',{}),'absent')
 const omitted={...rows[0],records:rows[0].records.map(record=>({...record,omit:true}))}
 assert.equal(geneState(omitted,'REF',{}),'missing')
})
test('the table tells missing and excluded apart, and says when a condition gets no fold change at all',()=>{
 const {rows,exclusions}=setup({'a.1':{A:false,B:true,T:true},'a.2':{A:true,B:false,T:true}},[['a.2','B']])
 assert.deepEqual(coverageNotes(rows,['T','A','B'],['A','B'],exclusions),{missing:[{assay:'A',count:1}],excluded:[{assay:'B',count:1}],noResult:true})
 assert.equal(coverageNotes(rows,['T','A'],['A'],exclusions).noResult,false)
 assert.equal(coverageNotes(rows,['T'],[],exclusions).noResult,false)
})

/** Two cultures per day; the days in `off` have no target Ct in culture 1. */
function course(off,excluded=[],days=[0,7]){
 const cultures=Object.fromEntries(days.flatMap(day=>[1,2].map(n=>[`cells day ${day}.${n}`,{REF:true,T:!(off.includes(day)&&n===1)}])))
 const rows=setup(cultures).rows.map(row=>({...row,metadata:{...row.metadata,timepoint:Number(row.name.split(' ')[2].split('.')[0]),time_unit:'day'}}))
 const conditions=conditionRows(rows,Object.fromEntries(rows.map(row=>[row.name,row.name.slice(0,-2)]))),start=rows.slice(0,2).map(row=>row.name)
 return controlGaps(conditions,{all:start},['REF'],['T'],Object.fromEntries(excluded.flatMap(([name,assay])=>[1,2].map(n=>[`${name}:${assay}:${n}`,'No Ct']))))
}
test('in a time course the calculation moves to a later day when half of the controls have no target, and that is said',()=>{
 const [gap]=course([0]);assert.deepEqual([gap.assay,gap.left,gap.later],['T',1,true])
 // Without a later day there is nothing to move to.
 assert.equal(course([0],[],[0])[0].later,false)
 // One failed culture out of three stops the gene instead.
 assert.equal(setup({'ctrl.1':noTarget,'ctrl.2':fine,'ctrl.3':fine,'drug.1':fine}).gaps()[0].later,false)
})
test('a target that was excluded in every control culture that is left is reported, without wells to exclude',()=>{
 const gaps=setup({'ctrl.1':fine,'ctrl.2':fine,'drug.1':fine},[['ctrl.1','REF'],['ctrl.2','T']]).gaps()
 assert.deepEqual(gaps.map(gap=>[gap.assay,gap.reference,gap.samples,gap.left,gap.wells]),[['T',false,['ctrl.2'],0,[]]])
 assert.equal(gaps.some(stopsCalculation),false)
})
test('a target that was never measured in one control culture is reported, without wells to exclude',()=>{
 const [gap]=setup({'ctrl.1':{REF:true},'ctrl.2':fine,'ctrl.3':fine,'drug.1':fine}).gaps()
 assert.deepEqual([gap.assay,gap.samples,gap.wells,gap.left],['T',['ctrl.1'],[],2])
 // A gene that no control culture was measured for belongs to other samples.
 assert.deepEqual(setup({'ctrl.1':{REF:true},'ctrl.2':{REF:true},'drug.1':fine}).gaps(),[])
})
