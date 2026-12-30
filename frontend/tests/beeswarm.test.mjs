import test from 'node:test'
import assert from 'node:assert/strict'
import {loadTs} from './loadTs.mjs'
const {beeswarm,groupedSwarm}=await loadTs('beeswarm')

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

test('the wells of one culture stand together, culture after culture',()=>{
 const {centres,offsets}=groupedSwarm([[50,50,50,50],[50,50,50,50],[50,50,50,50]],3,150)
 assert.ok(centres[0]<centres[1]&&centres[1]<centres[2]);assert.equal(centres[1],0)
 const places=offsets.map(group=>[Math.min(...group),Math.max(...group)])
 assert.ok(places[0][1]+6<=places[1][0]&&places[1][1]+6<=places[2][0],'cultures do not mix')
 for(const group of offsets)assert.equal(new Set(group).size,4)
 assert.ok(offsets.flat().every(x=>Math.abs(x)<=75))
})

test('without room for that, all wells form one swarm inside the room',()=>{
 const groups=Array.from({length:36},()=>[40,41,42,43]),{offsets,width}=groupedSwarm(groups,3,120)
 assert.equal(offsets.length,36);assert.ok(offsets.every(group=>group.length===4))
 assert.ok(offsets.flat().every(x=>Math.abs(x)<=60+1e-9));assert.ok(width<=120+7)
 // Dots of different cultures may stand anywhere, but never on top of each other while there is room.
 const few=groupedSwarm([[40],[40],[40]],3,12).offsets.flat();assert.equal(new Set(few).size,3)
})

test('cultures only get a place of their own when no well then covers another one',()=>{
 // Four equal wells need four dots of 6.8 beside each other; three such cultures do not fit in 45.
 const groups=[[50,50,50,50],[70,70,70,70],[90,90,90,90]],{centres,offsets}=groupedSwarm(groups,3,45)
 assert.deepEqual(centres,[0,0,0])
 for(const group of offsets)for(const [i,a] of group.entries())for(const [j,b] of group.entries())if(i<j)assert.ok(Math.abs(a-b)>=6)
})

test('one group is centred, and an empty one keeps its place',()=>{
 assert.deepEqual(groupedSwarm([[10,50,90]],3,100).offsets,[[0,0,0]])
 assert.deepEqual(groupedSwarm([[],[10]],3,100).offsets[0],[])
 assert.deepEqual(groupedSwarm([],3,100).offsets,[])
})
