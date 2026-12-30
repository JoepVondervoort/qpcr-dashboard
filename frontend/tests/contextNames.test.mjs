import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {withContext}=await loadTs('contextNames'),plots=await loadTs('plotData'),controls=await loadTs('comparisonControls')
const setup=await loadTs('setupSamples'),{conditionAxis}=await loadTs('conditionAxis'),{controlsNow}=await loadTs('carryOver'),{withoutPrefix}=await loadTs('sampleNames')
const {figureCategories}=await loadTs('figureConditions')
/** The same cases as in backend/test_cell_lines.py: both sides must name a condition alike. */
const NAMES=[
 ['p21 50 nM',{cell_line:'HeLa'},'HeLa · p21 50 nM'],
 ['p21',{cell_line:'HeLa',confluency:'80%'},'HeLa · 80% confluency · p21'],
 ['p21',{cell_line:'HeLa',confluency:'80'},'HeLa · 80% confluency · p21'],
 ['p21',{confluency:'80 % confluent'},'80% confluency · p21'],
 ['p21',{confluency:'overgrown'},'overgrown · p21'],
 ['MK_IMR90_p21',{cell_line:'IMR-90'},'MK_IMR90_p21'],
 ['HeLa · p21',{cell_line:'HeLa'},'HeLa · p21'],
 ['HeLaS3 p21',{cell_line:'HeLa'},'HeLa · HeLaS3 p21'],
 ['x_confluency_100% p21',{confluency:'100%'},'x_confluency_100% p21'],
 ['confluent p21 80 nM + sc 100 nM',{confluency:'80%'},'80% confluency · confluent p21 80 nM + sc 100 nM'],
 ['80 % confluent p21',{confluency:'80%'},'80 % confluent p21'],
 ['p21',{cell_line:'  ',confluency:null},'p21'],
 ['p21',{},'p21'],
]
test('a cell line or confluency filled in separately is part of the name, unless the name already says it',()=>{
 for(const [label,context,expected] of NAMES){assert.equal(withContext(label,context),expected);assert.equal(withContext(expected,context),expected,'naming twice changes nothing')}
})

/** As in test_cell_lines.py: "D283" is a cell line, not day 283. */
const TIMED=[['p21','D283','D283 · p21 · Day 2'],['p21','hCMEC/D3','hCMEC/D3 · p21 · Day 2'],['p21 day 2','HeLa','HeLa · p21 · Day 2'],['day 2','D341','D341 · Day 2'],['HeLa p21 48h','HeLa','HeLa p21 · Day 2']]
test('a cell line is not read as a time point',()=>{
 for(const [condition,cell_line,expected] of TIMED)assert.equal(plots.analysisGroup({condition,series:condition,timepoint:2,time_unit:'day',replicate:'1',cell_line}),expected)
})

const LINES=['HeLa','HEK293'],TREATMENTS=['p21 50 nM','scrmbl 50 nM']
const twoLines=LINES.flatMap((cell_line,l)=>TREATMENTS.flatMap((condition,t)=>[1,2].map(n=>({name:`s${l}${t}.${n}`,metadata:{condition,series:condition,timepoint:null,time_unit:'day',concentration_nm:50,replicate:String(n),role:'biological',cell_line,confluency:null}}))))
const rowsOf=samples=>samples.map(({name,metadata})=>({key:name,run:'r',name,metadata,records:[]}))
const groupsOf=samples=>Object.fromEntries(samples.map(({name,metadata})=>[name,plots.analysisGroup(metadata)]))

test('two cell lines with the same condition name are different conditions, as in step 1',()=>{
 const rows=rowsOf(twoLines),groups=groupsOf(twoLines),conditions=controls.conditionRows(rows,groups)
 assert.equal(conditions.length,setup.sampleGroups(rows).length)
 assert.deepEqual(conditions.map(row=>row.condition),['HEK293 · p21 50 nM','HEK293 · scrmbl 50 nM','HeLa · p21 50 nM','HeLa · scrmbl 50 nM'])
 const filled=controls.fillControls(rows,groups,setup.suggestedBaselineSamples(rows))
 assert.deepEqual(filled['HeLa · p21 50 nM'],['s01.1','s01.2'],'compared with the control of its own cell line')
 assert.deepEqual(filled['HEK293 · p21 50 nM'],['s11.1','s11.2'])
 assert.deepEqual(controls.controlIssues(filled,conditions),[])
 assert.ok(conditions.every(row=>controls.contextWarning(row,filled[row.condition],conditions)===null))
 const choices=setup.controlChoices(rows,'')
 assert.deepEqual(choices.map(choice=>choice.label),['p21','scrmbl'],'one choice, matched to each cell line')
})

test('a control from another cell line is asked for, not guessed; once chosen it is allowed with a warning',()=>{
 const samples=twoLines.filter(({name})=>!name.startsWith('s11')),rows=rowsOf(samples),groups=groupsOf(samples),conditions=controls.conditionRows(rows,groups)
 const filled=controls.fillControls(rows,groups,setup.suggestedBaselineSamples(rows)),hek=conditions.find(row=>row.condition.startsWith('HEK293'))
 assert.equal(filled[hek.condition],undefined)
 const chosen=controls.fillControls(rows,groups,['s01.1','s01.2'],true)
 assert.deepEqual(chosen[hek.condition],['s01.1','s01.2'])
 assert.equal(controls.contextWarning(hek,chosen[hek.condition],conditions),'Different cell line: HEK293 is compared with HeLa.')
 const unknown=controls.conditionRows(rowsOf([{name:'a',metadata:{...samples[0].metadata,cell_line:null}},samples[2]]),{a:'a',[samples[2].name]:'b'})
 assert.equal(controls.contextWarning(unknown[0],unknown[1].samples,unknown),null,'an empty cell line is not another cell line')
})

test('filling in the cell lines after a calculation keeps the control, now per cell line',()=>{
 const rows=rowsOf(twoLines),before=Object.fromEntries(twoLines.map(({name,metadata})=>[name,metadata.condition])),after=groupsOf(twoLines)
 const all=twoLines.filter(({metadata})=>metadata.condition.startsWith('scrmbl')).map(({name})=>name)
 const suggested=controls.fillControls(rows,after,setup.suggestedBaselineSamples(rows))
 const now=controlsNow({controls:{'p21 50 nM':all,'scrmbl 50 nM':all},groups:before,wells:{}},after,{},suggested)
 assert.deepEqual(now['HeLa · p21 50 nM'],['s01.1','s01.2']);assert.deepEqual(now['HEK293 · scrmbl 50 nM'],['s11.1','s11.2'])
 // An earlier choice that the suggestion does not follow stays open: the scientist is asked.
 const other=twoLines.filter(({metadata})=>metadata.condition.startsWith('p21')).map(({name})=>name)
 assert.equal(controlsNow({controls:{'p21 50 nM':other,'scrmbl 50 nM':other},groups:before,wells:{}},after,{},suggested)['HeLa · scrmbl 50 nM'],undefined)
})

test('figures show one group of dots per cell line, under the name of that cell line',()=>{
 const mapping=Object.fromEntries(twoLines.map(({name,metadata})=>[plots.sampleKey('r',name),metadata]))
 const points=twoLines.map(({name})=>plots.observation(name,'r','run',plots.namedAnnotation(mapping,'r',name),[1],''))
 const categories=figureCategories(points)
 assert.deepEqual(categories.map(category=>category.label),['HEK293 · p21 50 nM','HEK293 · scrmbl 50 nM','HeLa · p21 50 nM','HeLa · scrmbl 50 nM'])
 const timed=LINES.map(cell_line=>plots.observation('x','r','run_2',plots.namedAnnotation({x:{...twoLines[0].metadata,series:'LAD_confluency_100%',concentration_nm:null,cell_line,timepoint:7}},'r','x'),[1],''))
 assert.deepEqual(timed.map(point=>point.seriesLabel),['HeLa · 100% confluency · Run 2','HEK293 · 100% confluency · Run 2'])
 assert.notEqual(timed[0].series,timed[1].series)
})

test('the axis groups by cell line without loose dots in the names',()=>{
 const items=LINES.flatMap(line=>['scrmbl','p21'].map(name=>({key:`${line} ${name}`,label:`${line} · ${name} · 50 nM`,control:`${line} · scrmbl · 50 nM`,isControl:name==='scrmbl'})))
 const axis=conditionAxis(items)
 assert.deepEqual(axis.brackets.map(group=>group.label),['HeLa · 50 nM','HEK293 · 50 nM'])
 assert.deepEqual(axis.pair,{control:'scrmbl',treatment:'p21'})
 const one=conditionAxis(['scrmbl','p21'].map(name=>({key:name,label:`HeLa · ${name}`,control:'HeLa · scrmbl',isControl:name==='scrmbl'})))
 assert.equal(one.shared,'HeLa');assert.deepEqual(Object.values(one.short),['scrmbl','p21'])
})

test('a shared start of the sample names is also left out after a cell line',()=>{
 assert.equal(withoutPrefix('HeLa · LAD_x_p21','LAD_x_'),'HeLa · p21');assert.equal(withoutPrefix('LAD_x_p21','LAD_x_'),'p21');assert.equal(withoutPrefix('other','LAD_x_'),'other')
})
