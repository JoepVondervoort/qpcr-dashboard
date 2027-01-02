import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const plots=await loadTs('plotData'),setup=await loadTs('setupSamples'),times=await loadTs('timeTokens'),status=await loadTs('status'),carry=await loadTs('carryOver'),{analysisStale}=await loadTs('concentrations')
const {read,unclear,group,series}=JSON.parse(readFileSync(new URL('./timeNames.json',import.meta.url),'utf8'))

test('a time point with a comma is read only when it is clear, as in the backend',()=>{
 for(const [name,timepoint,unit,series] of read){const found=plots.suggestedMetadata(name);assert.deepEqual([found.timepoint,found.time_unit,found.series],[timepoint,unit,series],name)}
 for(const [name,unit] of unclear){const found=plots.suggestedMetadata(name);assert.deepEqual([found.timepoint,found.time_unit,found.series],[null,unit,found.condition],name)}
})
test('the condition and the series follow the time the scientist fills in',()=>{
 for(const [condition,timepoint,series,label] of group){
  const answered={...plots.suggestedMetadata(condition),timepoint}
  assert.equal(times.seriesAt(answered),series,condition);assert.equal(plots.analysisGroup({...answered,series}),label)
  // Another answer later starts from the saved series.
  assert.equal(times.seriesAt({...answered,series}),series)
 }
 const first={...plots.suggestedMetadata('drug 1,5 h'),timepoint:5,series:'drug 1,'}
 assert.equal(times.seriesAt({...first,timepoint:1.5}),'drug');assert.equal(times.seriesAt({...first,timepoint:null}),'drug 1,5 h')
 assert.equal(times.seriesAt({...first,series:'my own label',timepoint:1.5}),'my own label')
})
test('the treatment shows an unclear time until it is answered',()=>{
 const treatment=(name,timepoint)=>{const answered={...plots.suggestedMetadata(name),timepoint};return setup.treatmentLabel({...answered,series:times.seriesAt(answered)})}
 assert.equal(treatment('drug 1,5 h',null),'drug 1,5 h');assert.equal(treatment('drug 1,5 h',1.5),'drug');assert.equal(treatment('drug 1,5 h',5),'drug 1');assert.equal(treatment('drug 24 h',24),'drug')
})
test('step 1 offers a time field only for names with a comma in the time',()=>{
 for(const name of ['drug 1,5 h.1','drug 0,5 h.1','drug day 1,5.1'])assert.equal(times.hasCommaTime(name),true,name)
 for(const name of ['drug 24 h.1','drug 2,50 nM.1','drug','drug day 0,5 nM','drug 2, 24 h'])assert.equal(times.hasCommaTime(name),false,name)
})
test('a saved result with a misread time point is out of date, and the dashboard says why',()=>{
 assert.equal(analysisStale({context_revision:2,requires_time_review:true},2),true)
 const base={staleCount:1,resultCount:1,qcFindings:0,draftDirty:false,confounded:false,mixedRoles:[]}
 assert.match(status.dashboardStatus({...base,misreadNumbers:true}).items[0].text,/earlier version may have misread a number with a comma.*Check the doses and time points in step 1/)
})
test('the series leaves out the time, also with a dose behind the name or a new treatment',()=>{
 for(const [condition,was,timepoint,time_unit,expected] of series){const metadata={condition,series:was,timepoint,time_unit};assert.equal(times.seriesAt(metadata),expected,condition+' / '+was);assert.equal(times.seriesAt({...metadata,series:expected}),expected)}
 // The treatment is typed while the name still shows the time, and the time is filled in after that.
 assert.equal(times.seriesAt({condition:'siRNA 1,5 h',series:'siRNA 1,5 h',timepoint:1.5,time_unit:'hour'}),'siRNA')
})
test('a label that an earlier version made of a time with a comma is made again for every culture',()=>{
 const annotation=(name,more={})=>({...plots.suggestedMetadata(name),timepoint:.5,series:'drug',...more}),key=name=>plots.sampleKey('r',name),names=['drug 0,5 h.1','drug 0,5 h.2','drug 24 h.1']
 const now={[key(names[0])]:annotation(names[0],{replicate:'A'}),[key(names[1])]:annotation(names[1]),[key(names[2])]:plots.suggestedMetadata(names[2])}
 const saved={sample_groups:{[names[0]]:'drug 0, · Hour 0.5',[names[1]]:'drug 0, · Hour 0.5',[names[2]]:'my label'},sample_instances:{...now,[key(names[0])]:annotation(names[0],{series:'drug 0,'})}}
 const suggested=Object.fromEntries(names.map(name=>[name,plots.analysisGroup(now[key(name)])]))
 assert.deepEqual(carry.currentGroups(saved,now,'r',suggested),{[names[0]]:'drug · Hour 0.5',[names[1]]:'drug · Hour 0.5',[names[2]]:'my label'})
})
