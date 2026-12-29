import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {calculationSteps,conditionStep,defaultCulture,cycles,folds}=await loadTs('calculation')

const row=(sample,target,refs,controls,extra={})=>{
 const mean=values=>values.reduce((a,b)=>a+b,0)/values.length
 const reference=mean(Object.values(refs).map(mean)),delta=mean(target)-reference
 return {sample,target_assay:'CDKN1A',reference_assays:Object.keys(refs),target_ct_values:target,target_ct_mean:mean(target),reference_ct_values:refs,reference_ct_means:Object.fromEntries(Object.entries(refs).map(([gene,values])=>[gene,mean(values)])),reference_ct_mean:reference,delta_ct:delta,baseline_samples:controls,result_status:'complete',...extra}
}
const controls=['scr.1','scr.2']
const raw=[row('scr.1',[27,27.2],{gapdh:[18,18],rpl32:[16,16]},controls),row('scr.2',[27.4,27.4],{gapdh:[18.2,18],rpl32:[16,16.2]},controls),
 row('p21.1',[23,23.2],{gapdh:[18,18.1],rpl32:[16,16]},controls),row('p21.2',[22.9,22.9],{gapdh:[18,18],rpl32:[16.1,16.1]},controls)]
const controlDelta=(raw[0].delta_ct+raw[1].delta_ct)/2
const samples=raw.map(item=>{const ddct=item.delta_ct-controlDelta;return {...item,baseline_delta_ct:controlDelta,delta_delta_ct:ddct,fold_change:2**-ddct,log2fc:-ddct}})
const result={run_id:'r1',target_assay:'CDKN1A',reference_assays:['gapdh','rpl32'],samples,sample_groups:{'scr.1':'scr','scr.2':'scr','p21.1':'p21','p21.2':'p21'}}
const wells=[['A1','p21.1','CDKN1A',23],['A2','p21.1','CDKN1A',23.2],['A3','p21.1','CDKN1A',29.9,{omit:true}],['B1','p21.1','gapdh',18],['B2','p21.1','gapdh',18.1],['C1','p21.1','rpl32',16],['C2','p21.1','rpl32',16]]
 .map(([well,sample,assay,ct,extra={}])=>({well,sample,assay,ct,status:'detected',omit:false,run_id:'r1',measurement_id:well,...extra}))

test('the steps from wells to fold change reproduce the plotted value',()=>{
 const steps=calculationSteps(result,'p21.1',wells,{})
 assert.equal(steps.reproduces,true)
 assert.ok(Math.abs(steps.targetMean-23.1)<1e-12)
 assert.ok(Math.abs(steps.referenceMean-(18.05+16)/2)<1e-12,'every reference gene weighs the same')
 assert.ok(Math.abs(steps.deltaCt-(steps.targetMean-steps.referenceMean))<1e-12)
 assert.deepEqual(steps.controls.map(control=>control.sample),controls)
 assert.ok(Math.abs(steps.controlDeltaCt-controlDelta)<1e-12)
 assert.ok(Math.abs(steps.foldChange-samples[2].fold_change)<1e-12);assert.ok(Math.abs(steps.log2FoldChange-samples[2].log2fc)<1e-12)
})

test('each Ct names its well, and wells left out say why',()=>{
 const steps=calculationSteps(result,'p21.1',wells,{})
 const target=steps.genes.find(gene=>gene.role==='target')
 assert.deepEqual(target.wells,[{well:'A1',ct:23},{well:'A2',ct:23.2}])
 assert.deepEqual(target.leftOut,[{well:'A3',ct:29.9,reason:'omitted by the instrument'}])
 assert.deepEqual(steps.genes.map(gene=>gene.gene),['CDKN1A','gapdh','rpl32'])
 const excluded=calculationSteps(result,'p21.1',[...wells,{...wells[0],well:'A4',measurement_id:'A4',ct:31}],{A4:'air bubble'})
 assert.deepEqual(excluded.genes[0].leftOut.at(-1),{well:'A4',ct:31,reason:'air bubble'})
})

test('wells that changed after the calculation are not given the saved Cts',()=>{
 const steps=calculationSteps(result,'p21.1',wells.map(w=>w.well==='A1'?{...w,ct:20}:w),{})
 assert.deepEqual(steps.genes[0].wells,[{well:null,ct:23},{well:null,ct:23.2}])
})

test('a saved value that the steps do not give is reported, not hidden',()=>{
 const changed={...result,samples:samples.map(item=>item.sample==='p21.1'?{...item,fold_change:99}:item)}
 assert.equal(calculationSteps(changed,'p21.1',wells,{}).reproduces,false)
})

test('a sample without a fold change keeps its steps and gives the reason',()=>{
 const missing={...result,samples:samples.map(item=>item.sample==='p21.1'?{...item,reference_ct_values:{gapdh:[18],rpl32:[]},reference_ct_means:{gapdh:18,rpl32:null},reference_ct_mean:null,delta_ct:null,delta_delta_ct:null,fold_change:null,log2fc:null,result_status:'missing_measurement'}:item)}
 const steps=calculationSteps(missing,'p21.1',wells,{})
 assert.equal(steps.foldChange,null);assert.match(steps.problem,/rpl32/);assert.equal(steps.reproduces,true)
 assert.equal(calculationSteps(result,'nobody',wells,{}),null)
})

test('the condition step gives the plotted centre and spread',()=>{
 const step=conditionStep(result,'p21.1','log2')
 assert.equal(step.condition,'p21');assert.equal(step.cultures.length,2)
 assert.ok(Math.abs(Math.log2(step.center)-(samples[2].log2fc+samples[3].log2fc)/2)<1e-12)
 const linear=conditionStep(result,'p21.1','linear')
 assert.ok(Math.abs(linear.center-(samples[2].fold_change+samples[3].fold_change)/2)<1e-12)
})

test('the chart step describes only the cultures that the filters leave in the chart',()=>{
 const step=conditionStep(result,'p21.1','log2',name=>name==='p21.1')
 assert.deepEqual(step.cultures.map(culture=>culture.sample),['p21.1'])
 assert.ok(Math.abs(step.center-samples[2].fold_change)<1e-12);assert.equal(step.sd,null)
 assert.equal(conditionStep(result,'p21.1','log2',()=>false),null)
})

test('the panel opens on a treated culture that has a fold change',()=>{
 assert.deepEqual(defaultCulture([result]),{run:'r1',sample:'p21.1'})
 const onlyControls={...result,samples:samples.slice(0,2)}
 assert.deepEqual(defaultCulture([onlyControls]),{run:'r1',sample:'scr.1'})
 assert.equal(defaultCulture([]),null)
})

test('numbers are written as scientists read them',()=>{
 assert.equal(cycles(6.074),'6.07');assert.equal(cycles(-2.985),'−2.98');assert.equal(cycles(-0.001),'0.00');assert.equal(cycles(null),'—')
 assert.equal(folds(7.8912),'7.89×');assert.equal(folds(0.03125),'0.0313×');assert.equal(folds(1),'1.00×');assert.equal(folds(153.2),'153×');assert.equal(folds(null),'—')
})
