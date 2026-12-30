import test from 'node:test'
import assert from 'node:assert/strict'
import {loadTs} from './loadTs.mjs'
const {beeswarm}=await loadTs('beeswarm')

test('dots with the same value stand side by side around the middle, without overlap',()=>{
 const offsets=beeswarm([50,50,50,50,50],4,200)
 assert.equal(new Set(offsets).size,5)
 for(const [i,a] of offsets.entries())for(const [j,b] of offsets.entries())if(i<j)assert.ok(Math.abs(a-b)>=8-1e-9)
 assert.ok(Math.abs(offsets.reduce((sum,x)=>sum+x,0)/5)<5,'centred on the gene')
})

test('dots that are apart stay in the middle, in the order they were given',()=>{
 assert.deepEqual(beeswarm([10,50,90],4,200),[0,0,0])
 const mixed=beeswarm([90,50,50],4,200)
 assert.equal(mixed[0],0);assert.notEqual(mixed[1],mixed[2])
})

test('many dots stay inside their room, even when they then touch',()=>{
 const offsets=beeswarm(Array.from({length:120},()=>40),4,100)
 assert.equal(offsets.length,120);assert.ok(offsets.every(x=>Math.abs(x)<=50+1e-9))
 assert.deepEqual(beeswarm([],4,100),[])
})
