import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {savedRunSetup}=await loadTs('runSetup'),plots=await loadTs('plotData')

function experiment(names,extra={}){
 const raw_records=names.flatMap((sample,column)=>['GAPDH','TG'].map((assay,gene)=>({run_id:'r2',run_name:'Two',sample,assay,ct:20,well:`${'AB'[gene]}${column+1}`,status:'detected',omit:false,sheet:'S'})))
 const sample_instances=Object.fromEntries(names.map(name=>[plots.sampleKey('r2',name),{...plots.suggestedMetadata(name),role:'biological'}]))
 return {id:'e',context_revision:3,raw_records,sample_instances,...extra}
}
const NAMES=['drugA.1','drugA.2','drugB.1','mock.1','mock.2'],MOCK=['mock.1','mock.2']
const read=(value,saved)=>savedRunSetup(value,value.sample_instances,'r2',saved)
const draft={context_revision:3,analysisConfig:{targetAssay:'TG',referenceAssays:['GAPDH'],baselineSample:''},baselineSamples:MOCK,comparisonControls:{drugA:MOCK,drugB:MOCK,mock:MOCK},excludedSamples:{'drugA.2':'lost'},hitThreshold:1.5,statisticsMethod:'descriptive',assumptionsConfirmed:false}

test('a run that is not open keeps the controls that were saved for it',()=>{
 const setup=read(experiment(NAMES,{analysis_setup_drafts:{r2:draft}}))
 assert.equal(setup.chosen,true)
 assert.deepEqual(setup.controlOf['drugA.1'],MOCK);assert.deepEqual(setup.controlOf['mock.1'],MOCK)
 assert.deepEqual(setup.excluded,['drugA.2']);assert.deepEqual(setup.references,['GAPDH'])
})
test('without a draft the last result counts, also one saved before controls were chosen per condition',()=>{
 const wells=Object.fromEntries(NAMES.map((name,column)=>[name,[`S!A${column+1}`,`S!B${column+1}`]]))
 const groups=Object.fromEntries(NAMES.map(name=>[name,name.slice(0,-2)])),saved={run_id:'r2',reference_assays:['GAPDH'],sample_groups:groups,sample_wells:wells}
 const perCondition=read(experiment(NAMES),{...saved,comparison_controls:{drugA:MOCK,drugB:MOCK,mock:MOCK}})
 assert.equal(perCondition.chosen,true);assert.deepEqual(perCondition.controlOf['drugB.1'],MOCK)
 const shared=read(experiment(NAMES),{...saved,baseline_samples:MOCK})
 assert.equal(shared.chosen,true);assert.deepEqual(shared.controlOf['drugB.1'],MOCK)
})
test('a run without a saved setup shows the suggestion, and says that it is one',()=>{
 const setup=read(experiment(['A_50nM.1','Scrambled_50nM.1']))
 assert.equal(setup.chosen,false)
 assert.deepEqual(setup.controlOf['A_50nM.1'],['Scrambled_50nM.1']);assert.deepEqual(setup.references,['GAPDH'])
 assert.deepEqual(read(experiment(NAMES)).controlOf,{})
})
test('a stability experiment has no controls or reference choice',()=>{
 const setup=read(experiment(['A_50nM.1','Scrambled_50nM.1'],{analysis_type:{type:'reference_stability'}}))
 assert.deepEqual([setup.stability,setup.controlOf,setup.references],[true,{},[]])
})
