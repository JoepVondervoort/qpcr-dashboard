import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {arrangement,cultureWells,readings,readingSummary,splitChanges,wellChoices,wellRanges}=await loadTs('replicateReading')
const split=(sample,extra={})=>({run_id:'r',plate:null,sample,wells:{},cultures:3,wells_per_culture:4,wells_per_gene:12,shape:[2,2],basis:'',...extra})
test('twelve wells can be divided into two or more equal cultures',()=>{
 assert.deepEqual(wellChoices(12),[1,2,3,4,6])
 assert.deepEqual(wellChoices(7),[1])
})
test('the same reading is stated once and hand edits are named',()=>{
 assert.deepEqual(readings([split('a'),split('b'),split('c',{edited:true,cultures:2})]),[
  {text:'3 cultures × 4 qPCR wells',samples:['a','b']},{text:'2 cultures · edited well by well',samples:['c']}])
})

test('the wells of each culture are written as compact blocks',()=>{
 assert.equal(wellRanges(['A1','A2','B1','B2']),'A1–B2')
 assert.equal(wellRanges(['A1','A2','A3','A4']),'A1–A4')
 assert.equal(wellRanges(['A1']),'A1')
 assert.equal(wellRanges(['A1','A2','B1','B3']),'A1, A2, B1, B3')
 assert.equal(wellRanges(['A1','A2','B1','B2','C1','C2','D1','D2']),'A1–D2')
})
test('each culture lists its wells, gene by gene when genes use other wells',()=>{
 const wells={A1:'p21.1',A2:'p21.1',A3:'p21.2',A4:'p21.2',C1:'p21.1',C2:'p21.1',C3:'p21.2',C4:'p21.2'}
 const records=Object.entries(wells).map(([well,sample])=>({run_id:'r',plate:null,well,sample,assay:well[0]==='A'?'CDKN1A':'GAPDH'}))
 assert.deepEqual(cultureWells(split('p21',{wells}),records),[
  {name:'p21.1',wells:'CDKN1A A1–A2 · GAPDH C1–C2'},{name:'p21.2',wells:'CDKN1A A3–A4 · GAPDH C3–C4'}])
})
test('arrangements are named by rows and columns',()=>{
 assert.equal(arrangement([2,2]),'2 × 2 block');assert.equal(arrangement([1,4]),'4 next to each other');assert.equal(arrangement([4,1]),'4 below each other')
})

test('the check says how the wells of one culture lie, so it can be judged at a glance',()=>{
 const split=(sample,extra={})=>({run_id:'r',plate:null,sample,wells:{},cultures:3,wells_per_culture:4,wells_per_gene:12,shape:[2,2],basis:'',...extra})
 assert.equal(readingSummary([split('a'),split('b')]),'3 cultures × 4 qPCR wells (2 × 2 block)')
 assert.equal(readingSummary([split('a'),split('b',{shape:[1,4]})]),'3 cultures × 4 qPCR wells (2 × 2 block); 3 cultures × 4 qPCR wells (4 next to each other)')
 assert.equal(readingSummary([split('a',{edited:true})]),'3 cultures · edited well by well')
})

test('changing several conditions sends one request per plate',()=>{
 const split=(sample,plate)=>({run_id:'r',plate,sample,wells:{},cultures:3,wells_per_culture:4,wells_per_gene:12,shape:[2,2],basis:''})
 assert.deepEqual(splitChanges([split('a','P1'),split('b','P2'),split('c','P1')],2),[{run_id:'r',plate:'P1',samples:['a','c'],wells_per_culture:2},{run_id:'r',plate:'P2',samples:['b'],wells_per_culture:2}])
 assert.deepEqual(splitChanges([split('a',null)],4,[1,4])[0].shape,[1,4])
})
