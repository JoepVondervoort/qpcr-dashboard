import test from 'node:test'
import assert from 'node:assert/strict'
import {loadTs} from './loadTs.mjs'
const {readSamples}=await loadTs('suggestedSamples')

const well=(position,assay,ct=20,sample='Unassigned sample',run_id='r1',plate)=>({run_id,well:position,assay,ct,sample,status:'detected',...(plate?{plate}:{})})
const suggestion=(wells,more={})=>({run_id:'r1',plate:null,kind:'unnamed',wells,samples:2,shape:[1,2],numbering:'band',controls:[],unfitted:[],late:[],summary:'2 samples',doubts:[],confident:true,...more})

test('the pattern read from the plate names the wells for the figures, without changing the experiment',()=>{
 const records=[well('A1','GAPDH'),well('A2','GAPDH'),well('B1','GAPDH')],before=structuredClone(records)
 const read=readSamples(records,{},[suggestion({A1:'Sample 1',A2:'Sample 1',B1:'NTC'})])
 assert.deepEqual(read.records.map(record=>record.sample),['Sample 1','Sample 1','NTC'])
 assert.deepEqual(records,before,'the imported records stay as they are')
 assert.deepEqual(read.used.map(item=>item.summary),['2 samples'])
})

test('numbered samples are one group, with the number as culture; NTC is a control',()=>{
 const read=readSamples([well('A1','GAPDH'),well('A2','GAPDH')],{},[suggestion({A1:'Sample 7',A2:'NTC'})])
 const own=read.annotations[JSON.stringify(['r1','Sample 7'])]
 assert.equal(own.condition,'All samples');assert.equal(own.replicate,'7');assert.equal(own.timepoint,null);assert.equal(own.role,'biological')
 assert.equal(read.annotations[JSON.stringify(['r1','NTC'])].role,'technical_control')
})

test('names the scientist gave are never replaced, and each plate has its own pattern',()=>{
 const records=[well('A1','GAPDH',20,'DMSO.1'),well('A2','GAPDH'),well('A1','GAPDH',20,'Unassigned sample','r1','Plate 2'),well('A1','GAPDH',20,'Unassigned sample','r2')]
 const read=readSamples(records,{},[suggestion({A1:'Sample 1',A2:'Sample 1'}),suggestion({A1:'Sample 9'},{plate:'Plate 2'})])
 assert.deepEqual(read.records.map(record=>record.sample),['DMSO.1','Sample 1','Sample 9','Unassigned sample'])
})

test('nothing to read leaves everything as it was',()=>{
 const records=[well('A1','GAPDH')],annotations={}
 const read=readSamples(records,annotations,[])
 assert.equal(read.records,records);assert.equal(read.annotations,annotations);assert.deepEqual(read.used,[])
})

test('a placeholder that names every well is read as well, but only by its own suggestion',()=>{
 const records=[well('A1','GAPDH',20,'Sample'),well('A2','GAPDH',20,'Sample')]
 const read=readSamples(records,{},[suggestion({A1:'Sample 1',A2:'Sample 2'},{kind:'placeholder'})])
 assert.deepEqual(read.records.map(record=>record.sample),['Sample 1','Sample 2'])
})
