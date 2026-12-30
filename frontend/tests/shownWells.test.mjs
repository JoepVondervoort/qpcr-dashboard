import test from 'node:test'
import assert from 'node:assert/strict'
import {loadTs} from './loadTs.mjs'
const {shownWells}=await loadTs('shownWells')
const well=(run_id,sample,ct=20)=>({run_id,sample,ct})
const technical=record=>record.sample==='NTC'

test('wells without a sample name are shown as long as their run has no named sample',()=>{
 const records=[well('r1','Unassigned sample'),well('r1','Unassigned sample'),well('r1','NTC',null)]
 assert.equal(shownWells(records,technical).length,2)
})

test('once a sample is named, the unnamed wells of that run are left out, as in the analysis',()=>{
 const records=[well('r1','Unassigned sample'),well('r1','DMSO.1'),well('r2','Unassigned sample')]
 assert.deepEqual(shownWells(records,technical).map(record=>`${record.run_id} ${record.sample}`),['r1 DMSO.1','r2 Unassigned sample'])
})
