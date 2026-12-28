import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const controls=await loadTs('comparisonControls'),setup=await loadTs('setupSamples'),plots=await loadTs('plotData')
const LAIA=['25 nm p21','25nm scrmbl','50 nM p21','50 nM scrmbl','75 nM p21','75 nM scrmbl','CMV - DOX','CMV + DOX']
const reps=condition=>[1,2,3].map(n=>`${condition}.${n}`)
function plate(conditions){
 const names=conditions.flatMap(reps)
 const rows=names.map(name=>({key:name,run:'r',name,metadata:{...plots.suggestedMetadata(name),role:'biological'},records:[]}))
 const groups=Object.fromEntries(names.map(name=>[name,name.slice(0,-2)]))
 return {rows,groups,conditions:controls.conditionRows(rows,groups),filled:controls.fillControls(rows,groups,setup.suggestedBaselineSamples(rows))}
}
test('every dose is paired with its own scrmbl and + DOX with - DOX',()=>{
 const {filled,conditions}=plate(LAIA)
 assert.deepEqual(filled['25 nm p21'],reps('25nm scrmbl'))
 assert.deepEqual(filled['75 nM p21'],reps('75 nM scrmbl'))
 assert.deepEqual(filled['CMV + DOX'],reps('CMV - DOX'))
 assert.deepEqual(filled['CMV - DOX'],reps('CMV - DOX'))
 assert.deepEqual(controls.controlIssues(filled,conditions),[])
 assert.ok(conditions.every(row=>controls.doseWarning(row,filled[row.condition],conditions)===null))
})
test('an unclear control is asked for, not guessed',()=>{
 const {filled,conditions}=plate(['100 nM p21','25 nM scrmbl','50 nM scrmbl','untreated'])
 assert.equal(filled['100 nM p21'],undefined)
 assert.equal(filled.untreated,undefined)
 assert.match(controls.controlIssues(filled,conditions)[0],/100 nM p21, untreated/)
})
test('the only control there is is proposed for other doses, with a warning',()=>{
 const {filled,conditions}=plate(['25 nM p21','75 nM p21','25 nM scrmbl'])
 assert.deepEqual(filled['75 nM p21'],reps('25 nM scrmbl'))
 const row=conditions.find(value=>value.condition==='75 nM p21')
 assert.equal(controls.doseWarning(row,filled['75 nM p21'],conditions),'Different concentration: 75 nM is compared with 25 nM.')
})
test('choosing a control makes that condition define its own 1x, without changing the input',()=>{
 const {filled,conditions}=plate(LAIA),before=structuredClone(filled)
 const next=controls.chooseControl(filled,conditions,'CMV - DOX',reps('25nm scrmbl'))
 assert.deepEqual(filled,before)
 assert.match(controls.controlIssues(next,conditions)[0],/CMV - DOX is used as a control/)
 const other=controls.chooseControl(filled,conditions,'25 nm p21',reps('50 nM p21'))
 assert.deepEqual(other['50 nM p21'],reps('50 nM p21'))
 assert.deepEqual(controls.controlIssues(other,conditions),[])
})
test('individual control samples can be chosen',()=>{
 const {filled,conditions}=plate(LAIA)
 const some=controls.chooseControl(filled,conditions,'25 nm p21',reps('25nm scrmbl').slice(0,2))
 assert.equal(controls.controlCondition(some['25 nm p21'],conditions),null)
 assert.equal(controls.controlLabel(some['25 nm p21'],conditions),'25nm scrmbl')
 assert.deepEqual(some['25nm scrmbl'],reps('25nm scrmbl'))
 assert.deepEqual(controls.controlIssues(some,conditions),[])
})
test('excluding samples or renaming a condition keeps the other choices',()=>{
 const {rows,groups,filled}=plate(LAIA)
 const left=controls.conditionRows(rows.filter(row=>row.name!=='25nm scrmbl.3'),groups)
 assert.deepEqual(controls.currentControls(filled,left)['25 nm p21'],['25nm scrmbl.1','25nm scrmbl.2'])
 const renamed=Object.fromEntries(Object.entries(groups).map(([name,group])=>[name,group==='CMV + DOX'?'Induced':group]))
 assert.deepEqual(controls.movedControls(filled,groups,renamed).Induced,reps('CMV - DOX'))
})
test('a time course shares its day 0 samples',()=>{
 const {filled}=plate(['A day 0','A day 7','B day 0','B day 7'])
 assert.equal(filled['B day 7'].length,6)
})
