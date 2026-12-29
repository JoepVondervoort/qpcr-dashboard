import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const doses=await loadTs('concentrations'),plots=await loadTs('plotData')

test('explicit molar concentrations are converted to nM without guessing bare numbers',()=>{
 for(const [text,value] of [['LNP_SCN1A_50nM.2',50],['Drug_0.05uM',50],['Drug 5e-2 μM',50],['Drug 150pM',.15],['Drug_50_1',null],['Drug 50nM and 150nM',null]])assert.equal(doses.inferConcentration(text),value)
})
const metadata=(dose,condition='SCN1A')=>({condition,series:condition,timepoint:null,time_unit:'day',replicate:'1',concentration_nm:dose})
test('same condition and series labels cannot pool different concentrations in figures or heatmaps',()=>{
 const mapping={a:metadata(50),b:metadata(150)}
 const a=plots.sampleAnnotation(mapping,'run','a'),b=plots.sampleAnnotation(mapping,'run','b')
 assert.notEqual(a.condition,b.condition)
 assert.notEqual(a.series,b.series)
 assert.notEqual(plots.observation('a','run','Run',a,[2],'test').category,plots.observation('b','run','Run',b,[4],'test').category)
 assert.notEqual(plots.observation('a','run','Run',{...a,timepoint:7},[2],'test').series,plots.observation('b','run','Run',{...b,timepoint:7},[4],'test').series)
 assert.equal(plots.analysisGroup(a),'SCN1A · 50 nM')
})
test('legacy pooled-dose results are stale even at the current mapping revision',()=>{
 assert.equal(doses.analysisStale({context_revision:2,requires_concentration_review:true},2),true)
 assert.equal(doses.analysisStale({context_revision:2,baseline_matching:'concentration'},2),false)
})

test('a dose at the end of a label is not repeated',()=>{
 const once=doses.withConcentration('p21 25 nM + DOX 1 uM',25)
 assert.equal(once,'p21 25 nM + DOX 1 uM · 25 nM')
 assert.equal(doses.withConcentration(once,25),once)
})
