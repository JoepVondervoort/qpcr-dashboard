import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const map=await loadTs('plateMap')
const wells=(...names)=>names.map(well=>({well}))
const shape=grid=>[grid.columns,grid.cells.map(cell=>cell?.well??null)]

test('the wells of one culture are drawn as they lie on the plate',()=>{
 assert.deepEqual(shape(map.dotGrid(wells('B2','A1','A2','B1'))),[2,['A1','A2','B1','B2']])
 assert.deepEqual(shape(map.dotGrid(wells('C5','C6','C7'))),[3,['C5','C6','C7']])
 // A block with one well missing keeps its shape.
 assert.deepEqual(shape(map.dotGrid(wells('A1','A2','B2'))),[2,['A1','A2',null,'B2']])
})
test('wells that lie apart, or under one another, go on one line',()=>{
 assert.deepEqual(shape(map.dotGrid(wells('A1','A13','P1'))),[3,['A1','A13','P1']])
 assert.deepEqual(shape(map.dotGrid(wells('D1','C1','B1','A1'))),[4,['A1','B1','C1','D1']])
 assert.deepEqual(shape(map.dotGrid(wells('A1','A2','B1','B2'),true)),[4,['A1','A2','B1','B2']])
 assert.deepEqual(shape(map.dotGrid([])),[0,[]])
 // Twelve wells under one another would make a very wide cell.
 assert.equal(map.dotGrid(wells(...Array.from({length:12},(_,index)=>`A${index*2+1}`))).columns,8)
})

test('a well that occurs twice in the file keeps both of its dots',()=>{
 assert.deepEqual(shape(map.dotGrid(wells('A1','A1','A2','B1'))),[4,['A1','A1','A2','B1']])
})

const cell=(culture,condition,assay='G')=>({culture,condition,assay})
test('lines separate conditions, cultures and genes, and nothing is drawn beside an empty well',()=>{
 const edges=map.wellEdges(new Map([['A1',cell('a1','a')],['A2',cell('a1','a')],['A3',cell('a2','a')],['A4',cell('b1','b')],['B1',cell('a1','a','H')],['B4',cell('b1','b')],['A6',cell('b1','b')]]))
 assert.deepEqual(edges.get('A1'),{left:null,top:null})
 assert.deepEqual(edges.get('A2'),{left:null,top:null})
 assert.equal(edges.get('A3').left,'culture')
 assert.equal(edges.get('A4').left,'condition')
 assert.equal(edges.get('B1').top,'gene')
 assert.equal(edges.get('B4').top,null)
 assert.equal(edges.get('A6').left,null)
})

test('two or more empty rows are summed up in one line',()=>{
 assert.deepEqual(map.rowSegments(new Set([0,1,14,15]),16),[{row:0},{row:1},{from:2,to:13},{row:14},{row:15}])
 assert.deepEqual(map.rowSegments(new Set([0,2]),3),[{row:0},{row:1},{row:2}])
 assert.deepEqual(map.rowSegments(new Set(),8),[{from:0,to:7}])
})

const row=(well,assay,role='sample',sample='s')=>({well,assay,role,sample})
test('a gene is named beside its rows, once per block of rows',()=>{
 const bands=map.rowBands([row('A1','GAPDH'),row('A2','GAPDH'),row('B1','GAPDH'),row('C1','RPL32'),row('E1','RPL32'),row('P1','GAPDH','control','water'),row('P2','RPL32','control','water')])
 assert.deepEqual(bands,[{from:0,to:1,label:'GAPDH'},{from:2,to:2,label:'RPL32'},{from:4,to:4,label:'RPL32'},{from:15,to:15,label:'water'}])
})
test('a row with two genes names both from left to right; more genes get no name instead of a wrong one',()=>{
 assert.deepEqual(map.rowBands([row('A9','GAPDH'),row('A1','RPL32'),row('B1','RPL32'),row('B9','GAPDH'),row('C1','GAPDH')]),[{from:0,to:1,label:'RPL32, GAPDH'},{from:2,to:2,label:'GAPDH'}])
 assert.deepEqual(map.rowBands([row('A1','A'),row('A2','B'),row('A3','C')]),[])
})
