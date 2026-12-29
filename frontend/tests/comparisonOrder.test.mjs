import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {comparisonOrder,controlTitle}=await loadTs('comparisonOrder')
const item=(label,control,isControl=false)=>({label,control,isControl})

test('each control stands before the conditions compared with it',()=>{
 const ordered=comparisonOrder([item('25 nM p21','25 nM scrmbl'),item('25 nM scrmbl','25 nM scrmbl',true),item('CMV + DOX','CMV - DOX'),item('CMV - DOX','CMV - DOX',true),item('100 nM p21','100 nM scrmbl'),item('100 nM scrmbl','100 nM scrmbl',true)])
 assert.deepEqual(ordered.map(entry=>entry.label),['25 nM scrmbl','25 nM p21','100 nM scrmbl','100 nM p21','CMV - DOX','CMV + DOX'])
})

test('one shared control comes first, then the conditions in natural order',()=>{
 assert.deepEqual(comparisonOrder([item('drug 10','mock'),item('mock','mock',true),item('drug 2','mock')]).map(entry=>entry.label),['mock','drug 2','drug 10'])
})

test('without controls (raw Ct) conditions keep their natural order',()=>{
 assert.deepEqual(comparisonOrder([item('b10',''),item('b2',''),item('a','')]).map(entry=>entry.label),['a','b2','b10'])
})

test('the axis names the control, or says that each condition has its own',()=>{
 assert.equal(controlTitle(['scrmbl']),'scrmbl')
 assert.equal(controlTitle(['25 nM scrmbl','CMV - DOX']),'own control')
 assert.equal(controlTitle([]),'control')
})
