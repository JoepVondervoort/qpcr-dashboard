import test from 'node:test'
import assert from 'node:assert/strict'
import {loadTs as load} from './loadTs.mjs'

const {figureCategories,controlName,axisControl,controlPairs,conditionNotes,axisTitle,sampleControl,chosenControl}=await load('figureConditions')
const {observation}=await load('plotData')
const {readoutRows}=await load('figureReadout')

const meta=(condition,timepoint=null,series=condition)=>({condition,series,timepoint,time_unit:'day',replicate:'1'})
const point=(sample,metadata,control,isControl=false,values=[1])=>({...observation(sample,'run','run_1',metadata,values,''),...(control?{control:{...control,isControl}}:{})})
const named=name=>({name,label:name})

test('a control is named by its condition, or by its time point within its own series',()=>{
 assert.deepEqual(controlName(meta('CMV - DOX'),meta('CMV + DOX')),{name:'CMV - DOX',label:'CMV - DOX'})
 assert.deepEqual(controlName(meta('iPSC',0,'iPSC'),meta('iPSC',21,'iPSC')),{name:'iPSC · Day 0',label:'Day 0'})
 // Another series at the same time: the time point is not what makes it the control.
 assert.equal(controlName(meta('CMV - DOX',2,'CMV - DOX'),meta('CMV + DOX',2,'CMV + DOX')).label,'CMV - DOX')
 assert.equal(controlName(meta('scrmbl',0,'scrmbl'),meta('siRNA',2,'siRNA')).label,'scrmbl · Day 0')
})

test('conditions follow their control; time points follow time',()=>{
 const points=[point('a',meta('p21 10 nM'),named('scrmbl 10 nM')),point('b',meta('p21 5 nM'),named('scrmbl 5 nM')),point('c',meta('scrmbl 10 nM'),named('scrmbl 10 nM'),true),point('d',meta('scrmbl 5 nM'),named('scrmbl 5 nM'),true)]
 assert.deepEqual(figureCategories(points).map(c=>[c.label,c.isControl]),[['scrmbl 5 nM',true],['p21 5 nM',false],['scrmbl 10 nM',true],['p21 10 nM',false]])
 const days=[21,0,7].map(day=>point(`d${day}`,meta('iPSC',day,'iPSC')))
 assert.deepEqual(figureCategories(days).map(c=>c.label),['Day 0','Day 7','Day 21'])
})

test('the axis names one control, and does not pretend there is one when there are several',()=>{
 const own=[point('a',meta('p21 10 nM'),named('scrmbl 10 nM')),point('b',meta('p21 5 nM'),named('scrmbl 5 nM'))]
 assert.equal(axisControl(own),'own control')
 assert.equal(axisControl([own[0],point('c',meta('scrmbl 10 nM'),named('scrmbl 10 nM'),true)]),'scrmbl 10 nM')
 // Each series against its own Day 0.
 const days=[point('a',meta('A',7,'A'),{name:'A · Day 0',label:'Day 0'}),point('b',meta('B',7,'B'),{name:'B · Day 0',label:'Day 0'})]
 assert.equal(axisControl(days),'Day 0')
 // Two series against the Day 0 of one of them.
 assert.equal(axisControl([point('a',meta('A',7,'A'),{name:'A · Day 0',label:'Day 0'}),point('b',meta('B',7,'B'),{name:'A · Day 0',label:'A · Day 0'})]),'A · Day 0')
 assert.equal(axisControl([]),'control')
})

test('when the axis says "own control", every condition can still be traced to its control',()=>{
 const own=[point('a',meta('p21 10 nM'),named('scrmbl 10 nM')),point('b',meta('p21 5 nM'),named('scrmbl 5 nM')),point('b2',meta('p21 5 nM'),named('scrmbl 5 nM')),point('c',meta('scrmbl 5 nM'),named('scrmbl 5 nM'),true)]
 assert.deepEqual(controlPairs(own),['p21 5 nM vs scrmbl 5 nM','p21 10 nM vs scrmbl 10 nM'])
 // One control is already in the axis title.
 assert.deepEqual(controlPairs([own[0]]),[])
 const days=[point('a',meta('A',7,'A'),{name:'A · Day 0',label:'Day 0'}),point('b',meta('B',7,'B'),{name:'B · Day 0',label:'Day 0'})]
 assert.deepEqual(controlPairs(days),[])
 // Time courses against different other series: named as in the legend, with the run.
 const lines=[point('a',meta('A',7,'A'),{name:'X · Day 7',label:'X'}),point('b',meta('B',7,'B'),{name:'Y · Day 7',label:'Y'})]
 assert.deepEqual(controlPairs(lines),['A · Run 1 · Day 7 vs X · Day 7','B · Run 1 · Day 7 vs Y · Day 7'])
})

test('the y axis says what it shows, against what, and on which scale',()=>{
 const points=[point('a',meta('CMV + DOX'),named('CMV - DOX'))]
 assert.equal(axisTitle('expression',points,true),'Fold change vs CMV - DOX (log₂ scale)')
 assert.equal(axisTitle('expression',points,false),'Fold change vs CMV - DOX')
 assert.equal(axisTitle('ct',points,false),'Ct (cycles)')
})

test('each condition shows its number of cultures and its control',()=>{
 const treated={label:'p21 5 nM',control:'scrmbl 5 nM',isControl:false},control={label:'scrmbl 5 nM',control:'scrmbl 5 nM',isControl:true}
 assert.deepEqual(conditionNotes(treated,[3],{several:true,full:true}),['n = 3','vs scrmbl 5 nM'])
 // One control for the whole figure is on the axis already.
 assert.deepEqual(conditionNotes(treated,[3],{several:false,full:true}),['n = 3'])
 assert.deepEqual(conditionNotes(control,[3],{several:true,full:true}),['n = 3','control'])
 assert.deepEqual(conditionNotes(control,[3,3],{several:false,full:false}),['n = 3'])
 assert.deepEqual(conditionNotes(treated,[3,2],{several:false,full:false}),['n = 3 / 2'])
 assert.deepEqual(conditionNotes({...treated,control:''},[],{several:false,full:true}),['n = 0'])
})

test('the control of a sample comes from the saved result, per condition',()=>{
 const result={run_id:'run',sample_instances:{},baseline_samples:['a CTRL.1','b CTRL.1'],samples:[{sample:'a CTRL.1',baseline_samples:['a CTRL.1']},{sample:'a DOX.1',baseline_samples:['a CTRL.1']},{sample:'b DOX.1'}]}
 assert.deepEqual(sampleControl(result,'a DOX.1'),{name:'a CTRL',label:'a CTRL',isControl:false})
 assert.equal(sampleControl(result,'a CTRL.1').isControl,true)
 // Results saved with one shared control for everything.
 assert.equal(sampleControl(result,'b DOX.1').label,'a CTRL + b CTRL')
 assert.equal(sampleControl({run_id:'run',samples:[]},'x'),undefined)
})

test('a sample without a result was compared with nothing',()=>{
 const result={run_id:'run',sample_instances:{},baseline_samples:['A.1','B.1'],excluded_samples:['X.1'],samples:[{sample:'A.1'},{sample:'B.1'}]}
 assert.equal(sampleControl(result,'X.1'),undefined)
})

test('a control stays the control when some of its cultures are left out of 1×',()=>{
 const names=['C.1','C.2','C.3'],used=['C.1','C.2']
 const result={run_id:'run',sample_instances:{},sample_groups:Object.fromEntries([...names.map(name=>[name,'C']),['p21.1','p21']]),samples:[...names,'p21.1'].map(sample=>({sample,baseline_samples:used}))}
 assert.deepEqual(names.map(name=>sampleControl(result,name).isControl),[true,true,true])
 assert.equal(sampleControl(result,'p21.1').isControl,false)
})

test('the chosen control is not the later time point that one gene had to use',()=>{
 const day=n=>meta('iPSC',n,'iPSC'),names=['d0','d3','d7']
 const sample_instances=Object.fromEntries(names.map(name=>[JSON.stringify(['run',name]),day(Number(name[1]))]))
 const base={run_id:'run',sample_instances,sample_groups:{d0:'iPSC · Day 0',d3:'iPSC · Day 3',d7:'iPSC · Day 7'},baseline_samples:['d0'],effective_baseline_samples:['d3'],samples:names.map(sample=>({sample,baseline_samples:['d3']}))}
 const perCondition={...base,comparison_controls:Object.fromEntries(Object.values(base.sample_groups).map(group=>[group,['d0']]))}
 const perDose={...base,baseline_groups:[{concentration_nm:null,baseline_samples:['d0'],effective_baseline_samples:['d3']}]}
 for(const result of [base,perCondition,perDose]){
  assert.equal(chosenControl(result,'d7').label,'Day 0');assert.equal(chosenControl(result,'d0').isControl,true);assert.equal(chosenControl(result,'d3').isControl,false)
  assert.equal(sampleControl(result,'d3').isControl,true,'its fold change does use Day 3')
 }
})

test('runs with different controls are told apart under each condition',()=>{
 const at=(run,condition,control,isControl=false)=>({...observation(`${condition}.1`,`run${run}`,`run_${run}`,meta(condition),[1],''),control:{...named(control),isControl}})
 const points=[at(1,'Mock','Mock',true),at(1,'GFP','Mock'),at(1,'DOX','Mock'),at(2,'DOX','GFP'),at(2,'GFP','GFP',true)]
 const notes=Object.fromEntries(figureCategories(points).map(c=>[c.label,conditionNotes(c,[1,1],{several:true,full:true})[1]]))
 assert.deepEqual(notes,{Mock:'control',GFP:'vs Mock / control',DOX:'vs Mock / GFP'})
 assert.deepEqual(readoutRows(points,'expression','log2').map(row=>[row.seriesLabel,row.categoryLabel,row.isControl]),[['Run 1','Mock',true],['Run 1','DOX',false],['Run 1','GFP',false],['Run 2','DOX',false],['Run 2','GFP',true]])
})

test('a control that is called "control" is still named',()=>{
 const points=[point('a',meta('p21'),named('control')),point('b',meta('control'),named('control'),true)]
 assert.deepEqual(figureCategories(points).map(c=>conditionNotes(c,[1],{several:true,full:true})[1]),['control','vs control'])
})
