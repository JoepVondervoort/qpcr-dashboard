import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const overview=await loadTs('cultureOverview'),controls=await loadTs('comparisonControls'),setup=await loadTs('setupSamples'),plots=await loadTs('plotData')

test('cultures keep their replicate number; a name without one gets the lowest free number',()=>{
 const numbers=overview.cultureNumbers([{key:'x',replicate:''},{key:'y',replicate:'2'},{key:'z',replicate:''}])
 assert.deepEqual([...numbers],[['x','1'],['y','2'],['z','3']])
 assert.deepEqual([...overview.cultureNumbers([{key:'x',replicate:'B'}])],[['x','B']])
})

test('two cultures of one condition never get the same number, whatever the order of the file',()=>{
 const joined=[{key:'Scrambled.2',replicate:'2'},{key:'Scrambeld.1',replicate:'1'},{key:'Scrambled.1',replicate:'1'}]
 assert.deepEqual(Object.fromEntries(overview.cultureNumbers(joined)),{'Scrambeld.1':'1','Scrambled.1':'2','Scrambled.2':'3'})
 const unnamed=[{key:'b',replicate:''},{key:'a',replicate:''}]
 assert.deepEqual(Object.fromEntries(overview.cultureNumbers(unnamed)),{a:'1',b:'2'})
})

test('the design is one sentence built from the data',()=>{
 assert.equal(overview.designSentence([2,2,2,2,2,2],[4,4]),'6 conditions, each with 2 cultures. Each culture was measured in 4 qPCR wells per gene.')
 assert.equal(overview.designSentence([3,2],[4,3]),'2 conditions with 2 to 3 cultures each, 5 in total. Each culture was measured in 3 to 4 qPCR wells per gene.')
 assert.equal(overview.designSentence([1],[1]),'1 condition with 1 culture. Each culture was measured in 1 qPCR well per gene.')
 assert.equal(overview.designSentence([],[]),'')
})

function plate(names,prefix='P_'){
 const rows=names.flatMap(condition=>[1,2].map(n=>{const name=`${prefix}${condition}.${n}`;return {key:name,run:'r',name,metadata:{...plots.suggestedMetadata(name),role:'biological'},records:[]}}))
 const groups=Object.fromEntries(rows.map(row=>[row.name,plots.analysisGroup(plots.sampleAnnotation({},'r',row.name))]))
 return {rows,conditions:controls.conditionRows(rows,groups),filled:controls.fillControls(rows,groups,setup.suggestedBaselineSamples(rows))}
}
const names=blocks=>blocks.map(block=>[overview.blockTitle(block,condition=>condition),block.conditions.map(row=>row.condition),block.controls.map(row=>row.condition)])

test('each treatment stands next to its control at the same dose, lowest dose first',()=>{
 const {conditions,filled}=plate(['SCN1A_50nM','Scrambled_50nM','SCN1A_150nM','Scrambled_150nM'])
 assert.deepEqual(names(overview.comparisonBlocks(conditions,filled)),[
  ['50 nM',['P_SCN1A_50nM'],['P_Scrambled_50nM']],
  ['150 nM',['P_SCN1A_150nM'],['P_Scrambled_150nM']]])
})

test('one control for several conditions is one block, named after the comparison',()=>{
 const {conditions}=plate(['A','B','vehicle'],'')
 const chosen={A:['vehicle.1','vehicle.2'],B:['vehicle.1','vehicle.2'],vehicle:['vehicle.1','vehicle.2']}
 assert.deepEqual(names(overview.comparisonBlocks(conditions,chosen)),[['Compared with vehicle',['A','B'],['vehicle']]])
})

test('no condition is lost: without a control it is shown, and an unused control too',()=>{
 const {conditions}=plate(['A','B','vehicle','spare'],'')
 const chosen={A:['vehicle.1','vehicle.2'],vehicle:['vehicle.1','vehicle.2'],spare:['spare.1','spare.2']}
 assert.deepEqual(names(overview.comparisonBlocks(conditions,chosen)),[
  ['Compared with vehicle',['A'],['vehicle']],['No control chosen yet',['B'],[]],['Control without a treatment',[],['spare']]])
 assert.deepEqual(names(overview.comparisonBlocks(conditions,{})),[['',['A','B','spare','vehicle'],[]]])
})

test('a control that is itself compared with something shows both comparisons',()=>{
 const {conditions}=plate(['A','B','vehicle'],'')
 const chosen={A:['B.1','B.2'],B:['vehicle.1','vehicle.2'],vehicle:['vehicle.1','vehicle.2']}
 assert.deepEqual(names(overview.comparisonBlocks(conditions,chosen)),[['Compared with B',['A'],['B']],['Compared with vehicle',['B'],['vehicle']]])
})

test('a condition left out of the calculation is shown as that, not as one without a control',()=>{
 const {conditions}=plate(['A','B','vehicle'],'')
 const chosen={A:['vehicle.1','vehicle.2'],vehicle:['vehicle.1','vehicle.2']}
 assert.deepEqual(names(overview.comparisonBlocks(conditions,chosen,['B.1','B.2'])),[['Compared with vehicle',['A'],['vehicle']],['Excluded from the calculation',['B'],[]]])
})

test('a control at another dose is not put under one dose',()=>{
 const {conditions}=plate(['X_50nM','Scrambled_25nM'],'')
 const samples=['Scrambled_25nM.1','Scrambled_25nM.2'],own=Object.fromEntries(conditions.map(row=>[row.condition,samples]))
 const [block]=overview.comparisonBlocks(conditions,own)
 assert.equal(overview.blockTitle(block,condition=>condition),'Compared with Scrambled_25nM')
})

test('short condition names keep the part that differs, and never become equal',()=>{
 const metadata=name=>plots.sampleAnnotation({},'r',name)
 const label=overview.conditionLabels(['MK_LNP1_SCN1A_50nM.1','MK_LNP1_Scrambled_50nM.1'].map(name=>({group:plots.analysisGroup(metadata(name)),metadata:metadata(name)})),'MK_LNP1_')
 assert.deepEqual([...label.values()],['SCN1A 50 nM','Scrambled 50 nM'])
 const two=overview.conditionLabels([{group:'P_x · a',metadata:{...metadata('P_x'),condition:'P_x'}},{group:'P_x · b',metadata:{...metadata('P_x'),condition:'P_x'}}],'P_')
 assert.deepEqual([...two.values()],['x · a','x · b'])
 const timed=overview.conditionLabels([{group:'S_drug · Day 7',metadata:{...metadata('S_drug'),series:'S_drug',timepoint:7}}],'S_')
 assert.deepEqual([...timed.values()],['drug · Day 7'])
})

test('in a time course of one treatment the time is the name',()=>{
 const at=day=>({group:`S_drug · Day ${day}`,metadata:{...plots.sampleAnnotation({},'r','S_drug'),series:'S_drug',timepoint:day}})
 assert.deepEqual([...overview.conditionLabels([at(0),at(7)],'').values()],['Day 0','Day 7'])
 const two=[at(0),{group:'S_other · Day 0',metadata:{...at(0).metadata,series:'S_other'}}]
 assert.deepEqual([...overview.conditionLabels(two,'S_').values()],['drug · Day 0','other · Day 0'])
})

test('a dose that the dose field does not hold stays in the name',()=>{
 const named=name=>({group:name,metadata:plots.sampleAnnotation({},'r',name)})
 assert.deepEqual([...overview.conditionLabels([named('DrugA_10nM_DrugB_5uM'),named('vehicle')],'').values()],['DrugA 10nM DrugB 5uM','vehicle'])
})

test('conditions with the same name but another cell line are told apart',()=>{
 const item=(group,line)=>({group,metadata:{...plots.sampleAnnotation({},'r','A_50nM'),cell_line:line}})
 assert.deepEqual(overview.distinctLabels([item('A_50nM','HeLa'),item('A_50nM','HEK')],''),['A 50 nM · HeLa','A 50 nM · HEK'])
})
