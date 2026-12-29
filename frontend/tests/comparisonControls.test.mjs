import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const controls=await loadTs('comparisonControls'),setup=await loadTs('setupSamples'),plots=await loadTs('plotData')
const DOSE_SERIES=['25 nm p21','25nm scrmbl','50 nM p21','50 nM scrmbl','75 nM p21','75 nM scrmbl','CMV - DOX','CMV + DOX']
const reps=condition=>[1,2,3].map(n=>`${condition}.${n}`)
function plate(conditions){
 const names=conditions.flatMap(reps)
 const rows=names.map(name=>({key:name,run:'r',name,metadata:{...plots.suggestedMetadata(name),role:'biological'},records:[]}))
 const groups=Object.fromEntries(names.map(name=>[name,name.slice(0,-2)]))
 return {rows,groups,conditions:controls.conditionRows(rows,groups),filled:controls.fillControls(rows,groups,setup.suggestedBaselineSamples(rows))}
}
test('every dose is paired with its own scrmbl and + DOX with - DOX',()=>{
 const {filled,conditions}=plate(DOSE_SERIES)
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
 const {filled,conditions}=plate(DOSE_SERIES),before=structuredClone(filled)
 const {controls:next}=controls.chooseControl(filled,conditions,'CMV - DOX',reps('25nm scrmbl'))
 assert.deepEqual(filled,before)
 assert.match(controls.controlIssues(next,conditions)[0],/CMV - DOX is used as a control/)
 const {controls:other}=controls.chooseControl(filled,conditions,'25 nm p21',reps('50 nM p21'))
 assert.deepEqual(other['50 nM p21'],reps('50 nM p21'))
 assert.deepEqual(controls.controlIssues(other,conditions),[])
})
test('individual control samples can be chosen',()=>{
 const {filled,conditions}=plate(DOSE_SERIES)
 const {controls:some}=controls.chooseControl(filled,conditions,'25 nm p21',reps('25nm scrmbl').slice(0,2))
 assert.equal(controls.controlCondition(some['25 nm p21'],conditions),null)
 assert.equal(controls.controlLabel(some['25 nm p21'],conditions),'25nm scrmbl')
 assert.deepEqual(some['25nm scrmbl'],reps('25nm scrmbl'))
 assert.deepEqual(controls.controlIssues(some,conditions),[])
})
test('excluding samples keeps the other choices',()=>{
 const {rows,groups,filled}=plate(DOSE_SERIES)
 const left=controls.conditionRows(rows.filter(row=>row.name!=='25nm scrmbl.3'),groups)
 assert.deepEqual(controls.currentControls(filled,left)['25 nm p21'],['25nm scrmbl.1','25nm scrmbl.2'])
})
test('a control chosen by mistake is undone completely',()=>{
 const {filled,conditions}=plate(['A','B','scrmbl'])
 const wrong=controls.chooseControl(filled,conditions,'A',reps('B'))
 assert.deepEqual(wrong.controls.B,reps('B'))
 // Nothing uses B as a control any more, so B is compared with Scr again.
 const right=controls.chooseControl(wrong.controls,conditions,'A',reps('scrmbl'),wrong.displaced)
 assert.deepEqual(right.controls,filled)
 assert.deepEqual(right.displaced,{})
})
test('a control the scientist set on purpose is not undone',()=>{
 const {filled,conditions}=plate(['A','B','scrmbl'])
 const own=controls.chooseControl(filled,conditions,'B',reps('B'))
 const used=controls.chooseControl(own.controls,conditions,'A',reps('B'),own.displaced)
 assert.deepEqual(controls.chooseControl(used.controls,conditions,'A',reps('scrmbl'),used.displaced).controls.B,reps('B'))
})
test('one chosen control goes before the +/- pairs; pairs only fill what it leaves open',()=>{
 // A result saved with one shared control: every condition, also CMV + DOX, was compared with Untreated.
 const {rows,groups}=plate(['Untreated','CMV - DOX','CMV + DOX','Drug'])
 const shared=controls.fillControls(rows,groups,reps('Untreated'),true)
 assert.deepEqual([...new Set(Object.values(shared).flat())],reps('Untreated'))
 const doses=plate(DOSE_SERIES)
 const chosen=controls.fillControls(doses.rows,doses.groups,setup.suggestedBaselineSamples(doses.rows),true)
 assert.deepEqual(chosen['CMV + DOX'],reps('CMV - DOX'))
})
test('a control used in part is said',()=>{
 const {conditions}=plate(['A','Scr'])
 assert.equal(controls.partialWarning(reps('Scr'),conditions),null)
 assert.equal(controls.partialWarning(reps('Scr').slice(0,2),conditions),'Uses 2 of the 3 cultures of Scr as control.')
})
test('a time course shares its day 0 samples',()=>{
 const {filled}=plate(['A day 0','A day 7','B day 0','B day 7'])
 assert.equal(filled['B day 7'].length,6)
})
