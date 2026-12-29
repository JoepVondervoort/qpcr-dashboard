import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {carriedControls,carriedExclusions,controlsNow,currentGroups,followControls,followWells,sampleWells}=await loadTs('carryOver')
const reps=(condition,count=3)=>Array.from({length:count},(_,n)=>`${condition}.${n+1}`)
const OWN={siA:'ScrA',siB:'ScrB',ScrA:'ScrA',ScrB:'ScrB'}
const groups=Object.fromEntries(Object.keys(OWN).flatMap(condition=>reps(condition).map(name=>[name,condition])))
const controls=Object.fromEntries(Object.entries(OWN).map(([condition,control])=>[condition,reps(control)]))
const saved={controls,groups,wells:{}}

test('moving one sample leaves every control as chosen, in any order',()=>{
 // The reviewer's case: siB.3 turned out to be siA. siA must not be compared with ScrB.
 assert.deepEqual(carriedControls(saved,{...groups,'siB.3':'siA'},{}),controls)
})
test('a renamed condition keeps its control and a renamed control is followed',()=>{
 const names={siA:'Knockdown',ScrA:'Scrambled'}
 const found=carriedControls(saved,Object.fromEntries(Object.entries(groups).map(([name,group])=>[name,names[group]??group])),{})
 assert.deepEqual(found.Knockdown,reps('ScrA'));assert.deepEqual(found.Scrambled,reps('ScrA'));assert.deepEqual(found.siB,reps('ScrB'))
})
test('joined conditions are asked again when their controls differ; divided ones share theirs',()=>{
 const joined=Object.fromEntries(Object.entries(groups).map(([name,group])=>[name,group.startsWith('si')?'si':group]))
 assert.equal(carriedControls(saved,joined,{}).si,undefined)
 // An unclear condition is not filled in with a suggestion either.
 assert.equal(controlsNow(saved,joined,{},{si:reps('ScrB')}).si,undefined)
 const divided=carriedControls(saved,{...groups,'siA.1':'low','siA.2':'low','siA.3':'high'},{})
 assert.deepEqual([divided.low,divided.high],[reps('ScrA'),reps('ScrA')])
})
test('samples added later get the suggestion',()=>{
 const found=controlsNow(saved,{...groups,'new.1':'new'},{},{new:reps('ScrA'),siA:reps('ScrB')})
 assert.deepEqual(found.new,reps('ScrA'));assert.deepEqual(found.siA,reps('ScrA'))
})
const wells={'Drug.1':['A1','A2'],'Drug.2':['A3','A4'],'Scr.1':['B1','B2'],'Scr.2':['B3','B4']}
const quarter={'Drug.1':['A1','A2'],'Drug.2':['A3','A4'],...Object.fromEntries([1,2,3,4].map(n=>[`Scr.${n}`,[`B${n}`]]))}
const byName=value=>Object.fromEntries(Object.keys(value).map(name=>[name,name.slice(0,-2)]))
test('a whole control condition stays whole after another split, and one chosen culture is followed by its wells',()=>{
 const before={controls:{Drug:['Scr.1','Scr.2'],Scr:['Scr.1','Scr.2']},groups:byName(wells),wells}
 assert.deepEqual(carriedControls(before,byName(quarter),quarter),{Drug:reps('Scr',4),Scr:reps('Scr',4)})
 assert.deepEqual(carriedControls({...before,controls:{...before.controls,Drug:['Scr.2']}},byName(quarter),quarter).Drug,['Scr.3','Scr.4'])
 assert.deepEqual(followControls(['Scr.1','Scr.2'],before,byName(quarter),quarter),reps('Scr',4))
})
test('an excluded culture is followed by its wells and never returns unnoticed',()=>{
 const reasons={'Drug.2':'contaminated'}
 assert.deepEqual(carriedExclusions(reasons,wells,{...wells,'Drug.2':['A3'],'Drug.3':['A4']}),{exclusions:{'Drug.2':'contaminated','Drug.3':'contaminated'},unclear:[]})
 // Joined with other wells: still out, and marked for the scientist to check.
 const joined=carriedExclusions(reasons,wells,{Drug:['A1','A2','A3','A4']})
 assert.deepEqual(joined.unclear,['Drug.2']);assert.match(joined.exclusions.Drug,/contaminated.*Drug\.2/)
 // Analyses saved before wells were recorded only know names.
 assert.deepEqual(carriedExclusions(reasons,{},wells).exclusions,reasons)
 assert.deepEqual(carriedExclusions(reasons,{},{'Drug.1':['A1']}),{exclusions:{},unclear:['Drug.2']})
 // The names moved since, and the wells were never recorded: still out by name, but the scientist is asked.
 const unknown=carriedExclusions(reasons,{'Drug.1':['?!Drug.1'],'Drug.2':['?!Drug.2']},wells)
 assert.deepEqual(unknown.unclear,['Drug.2']);assert.match(unknown.exclusions['Drug.2'],/contaminated.*check/)
})
test('a plate added later does not make a sample another sample',()=>{
 assert.deepEqual(followWells('Drug.2',wells,{'Drug.2':['A3','A4','P2!A1']}),{names:['Drug.2'],exact:true})
})
test('wells are identified by sheet, so that they keep their identity when a plate joins the run',()=>{
 const record=(sample,well,sheet='S')=>({run_id:'r',sample,well,sheet})
 assert.deepEqual(sampleWells([record('a','A1'),record('a','A1'),record('a','A1','P2 › S'),record('Unassigned sample','A2'),{...record('a','B1'),run_id:'x'}],'r'),{a:['P2 › S!A1','S!A1']})
})
test('a condition corrected in Check samples replaces the one of the last calculation',()=>{
 const note=condition=>({condition,series:condition,timepoint:null,time_unit:'day',concentration_nm:null,replicate:'1',biological_unit_id:''})
 const key=name=>JSON.stringify(['r',name])
 const result={sample_groups:{a:'My own label',b:'My own label'},sample_instances:{[key('a')]:note('A'),[key('b')]:note('A')}}
 const now={[key('a')]:note('A'),[key('b')]:note('B')}
 assert.deepEqual(currentGroups(result,now,'r',{a:'A',b:'B',c:'C'}),{a:'My own label',b:'B',c:'C'})
 assert.deepEqual(currentGroups(null,now,'r',{a:'A'}),{a:'A'})
})
