import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const check=await loadTs('checkSamples'),setup=await loadTs('setupSamples'),plots=await loadTs('plotData'),plate=await loadTs('plateCheck')

function experiment(names,extra={}){
 const records=names.flatMap((sample,column)=>['GAPDH','SCN1A'].flatMap((assay,gene)=>[0,1].map(offset=>({
  run_id:'r',run_name:'Run',sample,assay,ct:20,well:`${'AB'[gene]}${column*2+offset+1}`,status:'detected',omit:false,measurement_id:`${sample}:${assay}:${offset}`}))))
 const annotations=Object.fromEntries(names.map(name=>[plots.sampleKey('r',name),{...plots.suggestedMetadata(name),role:'biological',...extra[name]}]))
 const rows=setup.setupSamples({raw_records:records},annotations)
 return {groups:setup.sampleGroups(rows),cards:plate.sampleCards(plate.wellRows(records,annotations,{})),prefix:setup.setupPrefix(rows)}
}

test('each condition lists its cultures with a number, a short name and a name that stands on its own',()=>{
 const {groups,cards,prefix}=experiment(['MK_LNP_SCN1A_50nM.2','MK_LNP_SCN1A_50nM.1','MK_LNP_Scrambled_50nM'])
 const conditions=check.checkConditions(groups,cards,()=>'#fff',prefix)
 assert.deepEqual(conditions.map(condition=>condition.label),['SCN1A 50 nM','Scrambled 50 nM'])
 assert.deepEqual(conditions[0].cultures.map(culture=>[culture.number,culture.short,culture.name]),
  [['1','SCN1A_50nM.1','SCN1A 50 nM · culture 1'],['2','SCN1A_50nM.2','SCN1A 50 nM · culture 2']])
 assert.equal(conditions[1].cultures[0].name,'Scrambled 50 nM · culture 1')
 assert.equal(conditions[0].cultures[0].fill,'#fff')
 assert.equal(conditions[0].cultures[0].card.genes.length,2)
})

test('a correction that is not saved yet is already in the names',()=>{
 const {groups,cards,prefix}=experiment(['MK_LNP_A_50nM.1','MK_LNP_A_50nM.2','MK_LNP_B_50nM.1'])
 const typed=sample=>sample.name.includes('_A_')?{...sample.metadata,condition:'MK_LNP_New',series:'MK_LNP_New'}:sample.metadata
 const [first]=check.checkConditions(groups,cards,()=>undefined,prefix,typed)
 assert.equal(first.label,'New 50 nM');assert.equal(first.cultures[0].name,'New 50 nM · culture 1')
 // A dose changed for one culture belongs to that culture, not to the whole condition.
 const one=sample=>sample.name.endsWith('A_50nM.1')?{...sample.metadata,concentration_nm:150}:sample.metadata
 const [mixed]=check.checkConditions(groups,cards,()=>undefined,prefix,one)
 assert.equal(mixed.mixed.dose,true);assert.equal(mixed.mixed.treatment,false)
 assert.deepEqual(mixed.cultures.map(culture=>culture.edited),['150 nM','50 nM'])
 assert.deepEqual(first.cultures.map(culture=>culture.edited),['',''])
})

test('wells without a sample name are not presented as a culture',()=>{
 const {groups,cards,prefix}=experiment(['a.1','Unassigned sample'])
 assert.deepEqual(check.checkConditions(groups,cards,()=>undefined,prefix).map(condition=>condition.label),['a'])
})

test('selecting a culture or gene opens a plate with its wells, and stays on the open plate when it has them too',()=>{
 const rows=[['r','P1','A1','s1','G'],['r','P2','A1','s2','G'],['r','P2','A2','s1','H'],['r',null,'A1','s3','G']].map(([run,plate,well,sample,assay])=>({run,runName:run,plate,well,sample,assay}))
 const places=check.platePlaces(rows),keys=places.map(place=>place.key)
 assert.deepEqual(places.map(place=>place.label),['P1','P2','r'])
 assert.equal(check.placeWith(places,rows,row=>row.sample==='s2',keys[0]),keys[1])
 assert.equal(check.placeWith(places,rows,row=>row.sample==='s1',keys[1]),keys[1])
 assert.equal(check.placeWith(places,rows,row=>row.sample==='s1',keys[2]),keys[0])
 assert.equal(check.placeWith(places,rows,()=>false,keys[1]),keys[1])
})
