import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {readings,wellChoices}=await loadTs('replicateReading')
const split=(sample,extra={})=>({run_id:'r',plate:null,sample,wells:{},cultures:3,wells_per_culture:4,wells_per_gene:12,shape:[2,2],basis:'',...extra})
test('twelve wells can be divided into two or more equal cultures',()=>{
 assert.deepEqual(wellChoices(12),[1,2,3,4,6])
 assert.deepEqual(wellChoices(7),[1])
})
test('the same reading is stated once and hand edits are named',()=>{
 assert.deepEqual(readings([split('a'),split('b'),split('c',{edited:true,cultures:2})]),[
  {text:'3 cultures × 4 qPCR wells',samples:['a','b']},{text:'2 cultures · edited well by well',samples:['c']}])
})
