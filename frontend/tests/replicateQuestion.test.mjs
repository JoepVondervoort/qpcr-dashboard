import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {answerOf,isAnswered,pairing,comparedInResults,comparedInSetup,culturesText,needsOtherTest,withAnswer,editedDesign,EMPTY_DESIGN}=await loadTs('replicateQuestion')
const cultures=(name,replicates=['1','2','3'],units=[])=>replicates.map((replicate,i)=>({name:`${name}.${i+1}`,replicate,unit:units[i]??''}))

test('nothing specific is the suggested answer until the scientist gives one',()=>{
 assert.equal(answerOf(undefined),'independent');assert.equal(answerOf({design_type:'unknown'}),'independent')
 assert.deepEqual(['paired','none','blocked','repeated'].map(design_type=>answerOf({design_type})),['paired','none','none','none'])
 assert.equal(isAnswered({design_type:'independent',confirmed:false}),false);assert.equal(isAnswered({design_type:'unknown',confirmed:true}),false)
 assert.equal(isAnswered({design_type:'paired',confirmed:true}),true)
})

test('choosing an answer does not confirm it, and choosing the saved one again changes nothing',()=>{
 const open=EMPTY_DESIGN,saved={...EMPTY_DESIGN,design_type:'independent',confirmed:true,time_origin:'Seeding'}
 assert.equal(withAnswer(saved,saved,'paired').confirmed,false);assert.equal(withAnswer(saved,saved,'paired').time_origin,'Seeding')
 assert.equal(editedDesign(withAnswer(withAnswer(saved,saved,'paired'),saved,'independent'),saved),null)
 assert.equal(editedDesign(withAnswer(withAnswer(open,open,'paired'),open,'independent'),open),null,'the suggested answer is no edit')
 assert.equal(editedDesign(withAnswer(open,open,'paired'),open).design_type,'paired')
})

test('cultures are paired by replicate, whatever their order, and the rest is named',()=>{
 const found=pairing(cultures('p21'),cultures('scr',['2','1']))
 assert.deepEqual(found.pairs,[['p21.1','scr.2'],['p21.2','scr.1']]);assert.deepEqual(found.unpaired,['p21.3']);assert.equal(found.problem,undefined)
 assert.deepEqual(pairing(cultures('p21',['1','2'],['donor B','donor A']),cultures('scr',['1','2'],['Donor A','donor B'])).pairs,[['p21.1','scr.2'],['p21.2','scr.1']])
})

test('unclear pairs are said, never guessed',()=>{
 assert.match(pairing(cultures('p21',['1','1']),cultures('scr')).problem,/replicate 1 more than once/)
 assert.match(pairing(cultures('p21',['','2']),cultures('scr')).problem,/p21\.1 has no replicate number/)
 assert.match(pairing(cultures('p21',['1','2'],['donor A']),cultures('scr')).problem,/biological unit/)
 assert.match(pairing(cultures('p21',['4','5']),cultures('scr')).problem,/at least two pairs/)
})

const annotation=(run,name)=>({replicate:name.split('.')[1],biological_unit_id:''})
test('the comparisons of all genes of a run are listed once, from results and from the setup',()=>{
 const result=gene=>({run_id:'R',target_assay:gene,sample_groups:{'p21.1':'p21','p21.2':'p21','scr.1':'scr','scr.2':'scr'},
  statistics:{method:'welch',comparisons:[{condition:'p21',baseline_samples:['scr.1','scr.2']}]}})
 const compared=comparedInResults([result('A'),result('B')],annotation)
 assert.equal(compared.length,1);assert.deepEqual(compared[0].own.map(c=>c.name),['p21.1','p21.2']);assert.deepEqual(compared[0].controls.map(c=>c.replicate),['1','2'])
 const conditions=[{condition:'p21',samples:['p21.1','p21.2']},{condition:'scr',samples:['scr.1','scr.2']}]
 assert.deepEqual(comparedInSetup(conditions,{p21:['scr.1','scr.2'],scr:['scr.1','scr.2']},'R',annotation),compared)
 assert.equal(culturesText(compared),'2 cultures per condition')
 assert.equal(culturesText([{condition:'p21',own:cultures('p21'),controls:cultures('scr',['1'])}]),'1–3 cultures per condition')
})

test('an answer that leads to another test needs a new calculation',()=>{
 const saved=method=>({statistics:{method,comparisons:[{}]}})
 assert.equal(needsOtherTest([saved('welch')],'independent'),false);assert.equal(needsOtherTest([saved('welch')],'paired'),true)
 assert.equal(needsOtherTest([saved('descriptive')],'independent'),true);assert.equal(needsOtherTest([{statistics:{method:'descriptive',comparisons:[]}},{}],'independent'),false)
})
