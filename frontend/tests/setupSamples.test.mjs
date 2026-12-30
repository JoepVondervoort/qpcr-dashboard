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
test('missing measurements are counted per sample, and omitted or excluded wells do not count as measured',()=>{
 const exp=experiment(),name='MK25026_IMR90_LNP1_Scrambled_50nM.1'
 const wells=exp.raw_records.filter(record=>record.sample===name&&record.assay==='GAPDH')
 wells[0].omit=true;wells[1].measurement_id='excluded-reference'
 const rows=setup.setupSamples(exp,exp.sample_instances).filter(row=>row.metadata.role!=='technical_control')
 const reviewed={'excluded-reference':'Reviewed failed well'}
 assert.deepEqual(setup.missingSampleMeasurements(rows,['GAPDH'],reviewed),[{sample:name,assays:['GAPDH']}])
 assert.deepEqual(setup.missingMeasurements(rows,['SCN1A','GAPDH'],reviewed).sort((a,b)=>a.assay.localeCompare(b.assay)),[{assay:'GAPDH',count:1},{assay:'SCN1A',count:1}])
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

test('a well without a name does not hide the part that all sample names share',()=>{
 const row=name=>({key:name,run:'r',name,metadata:{role:'biological'},records:[]})
 assert.equal(setup.setupPrefix([row('LAD_HDFn_a.1'),row('LAD_HDFn_b.1'),row('Unassigned sample')]),'LAD_HDFn_')
})
