import test from 'node:test'
import assert from 'node:assert/strict'
import {loadTs} from './loadTs.mjs'
const {conditionAxis,labelPlan}=await loadTs('conditionAxis')

const at=(label,control,isControl=false)=>({key:label,label,control,isControl})
const doses=[50,150,200].flatMap(dose=>[at(`EXP1 HeLa LNP1 Scrambled ${dose}nM`,`EXP1 HeLa LNP1 Scrambled ${dose}nM`,true),at(`EXP1 HeLa LNP1 SCN1A ${dose}nM`,`EXP1 HeLa LNP1 Scrambled ${dose}nM`)])

test('the part every condition shares is said once, and a treatment stands with its control under their dose',()=>{
 const axis=conditionAxis(doses)
 assert.equal(axis.shared,'EXP1 HeLa LNP1')
 assert.deepEqual(axis.brackets.map(group=>[group.label,group.keys.length]),[['50nM',2],['150nM',2],['200nM',2]])
 assert.deepEqual(doses.map(item=>axis.short[item.key]),['Scrambled','SCN1A','Scrambled','SCN1A','Scrambled','SCN1A'])
 assert.deepEqual(axis.pair,{control:'Scrambled',treatment:'SCN1A'})
 assert.equal(axis.controlName,'Scrambled')
})

test('the dose may also come first',()=>{
 const items=[at('5 nM scrmbl','5 nM scrmbl',true),at('5 nM p21','5 nM scrmbl'),at('25 nM scrmbl','25 nM scrmbl',true),at('25 nM p21','25 nM scrmbl')]
 const axis=conditionAxis(items)
 assert.deepEqual(axis.brackets.map(group=>group.label),['5 nM','25 nM'])
 assert.deepEqual(axis.pair,{control:'scrmbl',treatment:'p21'})
 assert.equal(axis.shared,'')
})

test('several treatments per dose keep their own names under the axis: no legend of two colors',()=>{
 const items=[5,25].flatMap(dose=>[at(`scrmbl ${dose} nM`,`scrmbl ${dose} nM`,true),at(`p21 ${dose} nM`,`scrmbl ${dose} nM`),at(`p53 ${dose} nM`,`scrmbl ${dose} nM`)])
 const axis=conditionAxis(items)
 assert.equal(axis.brackets.length,2);assert.equal(axis.pair,null)
 assert.deepEqual(items.map(item=>axis.short[item.key]).slice(0,3),['scrmbl','p21','p53'])
})

test('one dose typed in two ways is the same dose',()=>{
 const items=[at('25nm scrmbl','25nm scrmbl',true),at('25 nm p21','25nm scrmbl'),at('50 nM scrmbl','50 nM scrmbl',true),at('50 nm p21','50 nM scrmbl')],axis=conditionAxis(items)
 assert.deepEqual(axis.brackets.map(group=>group.label),['25nm','50 nM'])
 assert.deepEqual(axis.pair,{control:'scrmbl',treatment:'p21'})
 assert.deepEqual(conditionAxis([at('25nM scrmbl','25nM scrmbl',true),at('250 nM p21','25nM scrmbl'),...items.slice(2)]).brackets,[],'another dose is not')
})

test('a dose group and a plus/minus pair each get the words they share',()=>{
 const mixed=[at('CMV - DOX','CMV - DOX',true),at('CMV + DOX','CMV - DOX'),at('scrmbl 5 nM','scrmbl 5 nM',true),at('p21 5 nM','scrmbl 5 nM')],axis=conditionAxis(mixed)
 assert.deepEqual(axis.brackets.map(group=>group.label),['CMV','5 nM'])
 assert.deepEqual(mixed.map(item=>axis.short[item.key]),['- DOX','+ DOX','scrmbl','p21'])
 assert.equal(axis.pair,null);assert.equal(axis.controlName,null,'the controls have different names')
})

test('comparisons without a common part get no bracket, and no name is ever shortened to nothing',()=>{
 const loose=[at('mock','mock',true),at('p21','mock'),at('scrmbl 5 nM','scrmbl 5 nM',true),at('p53 5 nM','scrmbl 5 nM')],axis=conditionAxis(loose)
 assert.deepEqual(axis.brackets,[]);assert.equal(axis.controlName,null)
 assert.deepEqual(loose.map(item=>axis.short[item.key]),loose.map(item=>item.label))
 assert.deepEqual(Object.values(conditionAxis([at('HeLa','HeLa',true),at('HeLa p21','HeLa')]).short),['HeLa','HeLa p21'])
})

test('a control without its treatment, after filtering or a failed gene, still stands under its own dose',()=>{
 const axis=conditionAxis(doses.slice(0,5))
 assert.deepEqual(axis.brackets.map(group=>[group.label,group.keys.length]),[['50nM',2],['150nM',2],['200nM',1]])
 assert.deepEqual(axis.pair,{control:'Scrambled',treatment:'SCN1A'})
})

test('one control for all: names are shortened, there is nothing to group',()=>{
 const items=[at('LNP HeLa scrmbl','LNP HeLa scrmbl',true),at('LNP HeLa p21','LNP HeLa scrmbl'),at('LNP HeLa p53','LNP HeLa scrmbl')]
 const axis=conditionAxis(items)
 assert.equal(axis.shared,'LNP HeLa');assert.deepEqual(axis.brackets,[]);assert.equal(axis.pair,null)
 assert.deepEqual(Object.values(axis.short),['scrmbl','p21','p53'])
 assert.equal(axis.controlName,'scrmbl')
})

test('a number stays with its unit, and one condition keeps its full name',()=>{
 const axis=conditionAxis([at('Drug 50 nM','',false),at('Drug 50 uM','',false)])
 assert.deepEqual(Object.values(axis.short),['50 nM','50 uM'])
 assert.deepEqual(conditionAxis([at('HeLa p21 5 nM','')]).short,{'HeLa p21 5 nM':'HeLa p21 5 nM'})
})

test('equal short names in one bracket would be ambiguous, so those conditions keep their full names',()=>{
 const items=[at('A 5 nM','A 5 nM',true),at('B 5 nM','A 5 nM'),at('A 5 nM x','A 5 nM x',true),at('B 5 nM x','A 5 nM x')]
 const axis=conditionAxis(items),shown=items.map(item=>`${axis.brackets.find(group=>group.keys.includes(item.key))?.label??''}|${axis.short[item.key]}`)
 assert.equal(new Set(shown).size,items.length)
})

test('labels wrap between words when they fit, and are turned when a word is wider than its place',()=>{
 assert.deepEqual(labelPlan(['CMV + DOX','CMV - DOX'],60,12),{turned:false,lines:[['CMV +','DOX'],['CMV -','DOX']]})
 const turned=labelPlan(['Scrambled 50nM','SCN1A'],40,12)
 assert.equal(turned.turned,true);assert.deepEqual(turned.lines,[['Scrambled 50nM'],['SCN1A']])
 assert.ok(turned.lines.flat().every(line=>!line.endsWith('Scramble')),'a word is never cut')
})
