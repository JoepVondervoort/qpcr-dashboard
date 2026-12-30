import test from 'node:test'
import assert from 'node:assert/strict'
import {loadTs} from './loadTs.mjs'
const {CT_DOTS,cultureWells,ctAxisTitle,dotMeaning,drawnValues,hasDotChoice}=await loadTs('ctDots')

test('a figure always says what one dot is: a culture, a qPCR well, or both',()=>{
 assert.equal(dotMeaning('ct','cultures',[4,4,4]),'Each dot is one cell culture: the mean Ct of its 4 qPCR wells')
 assert.equal(dotMeaning('ct','wells',[4,4,4]),'Each dot is one qPCR well, 4 per cell culture')
 assert.equal(dotMeaning('ct','both',[4,4,4]),'Each large dot is one cell culture: the mean Ct of its 4 qPCR wells. Each small dot is one of those wells')
 assert.equal(dotMeaning('expression','wells',[4]),'Each dot is the fold change of one cell culture')
})

test('the number of wells is a range when cultures differ, and left out when it is not known',()=>{
 assert.equal(dotMeaning('ct','cultures',[4,2,3]),'Each dot is one cell culture: the mean Ct of its 2–4 qPCR wells')
 assert.equal(dotMeaning('ct','wells',[4,2,3]),'Each dot is one qPCR well, 2–4 per cell culture')
 assert.equal(dotMeaning('ct','cultures',[]),'Each dot is one cell culture: the mean Ct of its qPCR wells')
})

test('with one well per culture, a well and its culture are the same dot',()=>{
 for(const dots of Object.keys(CT_DOTS))assert.equal(dotMeaning('ct',dots,[1,1]),'Each dot is one cell culture, measured in one qPCR well')
 assert.equal(hasDotChoice([1,1]),false);assert.equal(hasDotChoice([]),false);assert.equal(hasDotChoice([1,2]),true)
})

test('the y-axis names the value of a dot, so an exported figure says it as well',()=>{
 assert.equal(ctAxisTitle('cultures'),'Mean Ct per culture');assert.equal(ctAxisTitle('wells'),'Ct per qPCR well');assert.equal(ctAxisTitle('both'),'Ct')
})

const point=values=>({sample:'a',values})
test('wells without a sample name are no cultures; a culture without a Ct has no wells to count',()=>{
 assert.deepEqual(cultureWells([point([20,21]),point([]),{...point([20,21,22]),unnamed:true}]),[2])
})

test('only dots that are drawn can fall outside the axis, and a well is counted once',()=>{
 const culture={...point([20,30]),omitted:[40]}
 assert.deepEqual(drawnValues(culture,'cultures'),[25,40])
 assert.deepEqual(drawnValues(culture,'wells'),[20,30,40])
 assert.deepEqual(drawnValues(culture,'both'),[20,30,40])
 assert.deepEqual(drawnValues(point([]),'cultures'),[])
})
