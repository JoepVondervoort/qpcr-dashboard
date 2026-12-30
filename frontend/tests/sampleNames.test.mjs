import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {sharedPrefix}=await loadTs('sampleNames')
test('the shared part of names ends at a separator, and never between a dose and its unit',()=>{
 assert.equal(sharedPrefix(['LAD081_HDFn_a','LAD081_HDFn_b']),'LAD081_HDFn_')
 assert.equal(sharedPrefix(['Drug 50 nM','Drug 50 uM']),'Drug ')
 assert.equal(sharedPrefix(['Exp_Drug_0.5 nM.1','Exp_Drug_0.5 nM.2']),'Exp_Drug_')
 assert.equal(sharedPrefix(['plate 50 alpha','plate 50 beta']),'plate 50 ')
})
