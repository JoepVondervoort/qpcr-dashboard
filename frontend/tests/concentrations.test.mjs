import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const doses=await loadTs('concentrations'),plots=await loadTs('plotData'),status=await loadTs('status')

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

// The same list as the backend tests use: both must read a name alike.
const NAMES=JSON.parse(readFileSync(new URL('./doseNames.json',import.meta.url),'utf8')),setup=await loadTs('setupSamples'),names=await loadTs('sampleNames')
test('a dose with a comma is read only when it is clear',()=>{
 for(const [text,value] of NAMES.read)assert.equal(doses.inferConcentration(text),value,text)
 for(const text of NAMES.unclear){assert.equal(doses.inferConcentration(text),null,text);assert.equal(doses.hasConcentration(text),true,text)}
})
test('a dose that is filled in loses nothing of the name',()=>{
 for(const [label,value,expected] of NAMES.label){assert.equal(doses.withConcentration(label,value),expected);assert.equal(doses.withConcentration(expected,value),expected)}
})
test('the treatment is the name without a clear dose; an unclear one stays visible',()=>{
 const treatment=(series,dose=null)=>setup.treatmentLabel({...metadata(dose),series})
 assert.equal(treatment('drug 0,5 nM',.5),'drug');assert.equal(treatment('drug 50 nM',50),'drug');assert.equal(treatment('drug, 50 nM',50),'drug')
 assert.equal(treatment('drug 2,50 nM'),'drug 2,50 nM');assert.equal(treatment('drug 2,50 nM · 2.5 nM',2.5),'drug 2,50 nM');assert.equal(treatment('drug 2, 50 nM',50),'drug 2')
})
test('the part all names share never ends inside a dose',()=>{
 assert.equal(names.sharedPrefix(['Drug 0,5 nM.1','Drug 0,5 uM.1']),'Drug ')
 assert.equal(names.sharedPrefix(['Drug 0,5 nM.1','Drug 0,25 nM.1']),'Drug ')
})
test('names with a comma stay apart through saving, reopening and correcting a dose',()=>{
 const stored=(name,dose)=>{const annotation=plots.sampleAnnotation({[plots.sampleKey('r',name)]:{...plots.suggestedMetadata(name),concentration_nm:dose}},'r',name);return annotation}
 const given=['drug 0,5 nM','drug 1,50 nM','drug 2,50 nM','drug day 0,5 nM','drug day 0,25 nM','p21,50 nM'].flatMap(name=>[.25,.5,1.5,2.5,5,50].map(dose=>[name,dose]))
 assert.equal(new Set(given.map(([name,dose])=>plots.analysisGroup(stored(name,dose)))).size,given.length)
 // What was shown is saved, and then another dose is filled in.
 const corrected=['drug 1,50 nM','drug 2,50 nM'].map((name,index)=>plots.analysisGroup({...stored(name,index+1.5),concentration_nm:50}))
 assert.deepEqual(corrected,['drug 1,50 nM','drug 2,50 nM'])
})
test('a saved result with a comma dose of an earlier version is out of date',()=>{
 assert.equal(doses.analysisStale({context_revision:2,requires_dose_review:true},2),true)
})
test('the dashboard says that an earlier version may have misread a dose',()=>{
 const base={staleCount:1,resultCount:1,qcFindings:0,draftDirty:false,confounded:false,mixedRoles:[]}
 assert.match(status.dashboardStatus({...base,misreadNumbers:true}).items[0].text,/earlier version may have misread a number with a comma.*Check the doses and time points in step 1/)
 assert.match(status.dashboardStatus(base).items[0].text,/samples, design or QC changed/)
})
