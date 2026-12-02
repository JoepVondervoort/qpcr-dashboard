import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const setup=await loadTs('setupSamples'),plots=await loadTs('plotData')
function experiment(){
 const records=[]
 for(const dose of [50,150,200])for(const treatment of ['SCN1A','Scrambled'])for(const replicate of [1,2])for(const assay of ['SCN1A','GAPDH'])for(const technical of [1,2]){
  const missing=dose===150&&treatment==='SCN1A'&&replicate===2&&assay==='SCN1A'
  records.push({run_id:'r',sample:`MK25026_IMR90_LNP1_${treatment}_${dose}nM.${replicate}`,assay,ct:missing?null:20+technical/10,status:missing?'undetermined':'detected',omit:false})
 }
 records.push({run_id:'r',sample:'H2O',assay:'SCN1A',ct:null,status:'undetermined',omit:false})
 const annotations=Object.fromEntries(records.map(row=>[plots.sampleKey(row.run_id,row.sample),{...plots.suggestedMetadata(row.sample),role:row.sample==='H2O'?'technical_control':'biological'}]))
 return {id:'e',context_revision:2,raw_records:records,sample_instances:annotations}
}
test('grouped setup shows six treatment/dose groups while keeping samples and technical wells distinct',()=>{
 const exp=experiment(),rows=setup.setupSamples(exp,exp.sample_instances)
 assert.equal(rows.length,13)
 const biological=rows.filter(row=>row.metadata.role!=='technical_control')
 const groups=setup.sampleGroups(biological)
 assert.equal(groups.length,6)
 assert.ok(groups.every(group=>group.samples.length===2))
 const prefix=setup.setupPrefix(rows)
 assert.equal(prefix,'MK25026_IMR90_LNP1_')
 assert.deepEqual([...new Set(groups.map(group=>setup.treatmentLabel(group.metadata,prefix)))],['SCN1A','Scrambled'])
})
test('comparison controls are suggested conservatively and QC controls are never candidates',()=>{
 const exp=experiment(),rows=setup.setupSamples(exp,exp.sample_instances)
 const controls=setup.suggestedBaselineSamples(rows)
 assert.equal(controls.length,6)
 assert.ok(controls.every(name=>name.includes('Scrambled')))
 const options=setup.controlChoices(rows,setup.setupPrefix(rows))
 assert.equal(options.length,2)
 assert.deepEqual(options.find(option=>option.label==='Scrambled').samples,controls)
 assert.ok(options.every(option=>!option.samples.includes('H2O')))
 const unnamed=[{name:'drug.1',metadata:{condition:'drug',series:'drug',timepoint:null,role:'biological'}}]
 assert.deepEqual(setup.suggestedBaselineSamples(unnamed),[])
})
test('comparison preview reports matched controls and missing biological measurements per dose',()=>{
 const exp=experiment(),rows=setup.setupSamples(exp,exp.sample_instances).filter(row=>row.metadata.role!=='technical_control')
 const controls=setup.suggestedBaselineSamples(rows)
 const preview=setup.comparisonPreview(rows,controls,['SCN1A','GAPDH'])
 assert.deepEqual(preview.map(group=>group.controls.length),[2,2,2])
 assert.deepEqual(preview[1].missing,[{assay:'SCN1A',count:1}])
 assert.equal(preview[0].treatments[0].count,2)
 const missing=setup.comparisonPreview(rows,controls.filter(name=>!name.includes('150nM')),['SCN1A'])
 assert.equal(missing[1].controls.length,0)
 assert.equal(missing[0].controls.length,2)
})
test('comparison preview distinguishes missing control references from incomplete treatments at every dose',()=>{
 const exp=experiment()
 for(const record of exp.raw_records)if(record.sample.includes('Scrambled')&&record.sample.endsWith('.2')&&record.assay==='GAPDH'){
  record.ct=null;record.status='undetermined'
 }
 const rows=setup.setupSamples(exp,exp.sample_instances).filter(row=>row.metadata.role!=='technical_control')
 const preview=setup.comparisonPreview(rows,setup.suggestedBaselineSamples(rows),['SCN1A','GAPDH'])
 assert.deepEqual(preview.map(group=>group.missingControls),Array(3).fill([{assay:'GAPDH',count:1}]))
 assert.deepEqual(preview[0].missingTreatments,[])
 assert.deepEqual(preview[1].missingTreatments,[{assay:'SCN1A',count:1}])
 assert.ok(preview.every(group=>group.missingControlValues.length===1&&group.missingControlValues[0].sample.includes('Scrambled')&&group.missingControlValues[0].assays[0]==='GAPDH'))
 const withoutReference=setup.comparisonPreview(rows,setup.suggestedBaselineSamples(rows),['SCN1A'])
 assert.ok(withoutReference.every(group=>group.missingControls.length===0))
 assert.deepEqual(withoutReference[1].missingTreatments,[{assay:'SCN1A',count:1}])
})
test('omitted and excluded reference wells cannot make a comparison control appear complete',()=>{
 const exp=experiment(),name='MK25026_IMR90_LNP1_Scrambled_50nM.1'
 const wells=exp.raw_records.filter(record=>record.sample===name&&record.assay==='GAPDH')
 wells[0].omit=true;wells[1].measurement_id='excluded-reference'
 const rows=setup.setupSamples(exp,exp.sample_instances).filter(row=>row.metadata.role!=='technical_control')
 const preview=setup.comparisonPreview(rows,setup.suggestedBaselineSamples(rows),['SCN1A','GAPDH'],{'excluded-reference':'Reviewed failed well'})
 assert.deepEqual(preview[0].missingControlValues,[{sample:name,assays:['GAPDH']}])
 assert.deepEqual(preview[0].missingTreatments,[])
})
test('samples from distinct runs, time points and cell lines keep separate groups',()=>{
 const row={key:'a',run:'r',name:'s',metadata:{condition:'drug',series:'drug',timepoint:0,time_unit:'day',role:'biological',cell_line:'AF22'},records:[]}
 assert.equal(setup.sampleGroups([row,{...row,key:'b',run:'other'},{...row,key:'c',metadata:{...row.metadata,timepoint:7}},{...row,key:'d',metadata:{...row.metadata,cell_line:'HeLa'}}]).length,4)
 const timeRows=[row,{...row,name:'late',metadata:{...row.metadata,timepoint:7}}]
 assert.deepEqual(setup.suggestedBaselineSamples(timeRows),['s'])
})
test('saved setup resumes only against the reviewed mapping revision',()=>{
 const exp=experiment(),draft={context_revision:2,analysisConfig:{targetAssay:'SCN1A',referenceAssays:['GAPDH'],baselineSample:''},baselineSamples:['scr.1'],excludedSamples:{},hitThreshold:1.5,statisticsMethod:'descriptive',assumptionsConfirmed:false,analyseAll:false}
 exp.analysis_setup_drafts={r:draft}
 assert.deepEqual(setup.readSetupDraft(exp,'r'),draft)
 assert.equal(setup.readSetupDraft({...exp,context_revision:3},'r'),null)
 assert.equal(setup.readSetupDraft({...exp,analysis_setup_drafts:{r:{}}},'r'),null)
})
