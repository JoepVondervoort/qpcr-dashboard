import test from 'node:test'
import assert from 'node:assert/strict'
import {loadTs} from './loadTs.mjs'
const {figureLegend,culturesText,errorBarText}=await loadTs('figureLegend')
const {showsSpread}=await loadTs('errorBars')

const base={gene:'SCN1A',kind:'expression',scale:'log2',bars:false,timed:false,control:'Scrambled',sameGroup:true,references:['GAPDH','c1orf43'],shared:'IMR90 LNP1',
 counts:[{label:'Scrambled 50 nM',n:3},{label:'SCN1A 50 nM',n:3}],errorBars:'auto',spread:'sd',threshold:null,markers:[],cautions:[]}

test('the legend text says what is shown, against what, how it was normalized and n',()=>{
 const text=figureLegend(base)
 assert.match(text,/^SCN1A\. Fold change relative to Scrambled in the same group \(2\^−ΔΔCt, assuming 100% amplification efficiency\), normalized to the mean Ct of GAPDH and c1orf43\./)
 assert.match(text,/Each dot is one culture \(biological replicate\), the mean of its qPCR wells\./)
 assert.match(text,/Horizontal lines: geometric mean\. Error bars: geometric SD \(×\/÷\)\./)
 assert.match(text,/n = 3 cultures per condition\./);assert.match(text,/All conditions: IMR90 LNP1\./);assert.match(text,/Dashed line: 1×, the control\./)
})

test('n is stated once, with the exceptions named, and never as "per time point" without time',()=>{
 assert.equal(culturesText([{label:'a',n:2},{label:'b',n:2},{label:'c',n:1}],false),'n = 2 cultures per condition, except c (n = 1).')
 assert.equal(culturesText([{label:'Day 0',n:3},{label:'Day 7',n:3}],true),'n = 3 cultures per time point.')
 assert.equal(culturesText([{label:'a',n:1}],false),'n = 1 culture per condition.')
 assert.equal(culturesText([1,2,3,4,5,6].map(n=>({label:`c${n}`,n})),false),'n = 1–6 cultures per condition: c1 1, c2 2, c3 3, c4 4, c5 5, c6 6.')
 assert.equal(culturesText([],false),'')
})

test('an SD of two cultures says little: it is only drawn from three, unless the scientist asks for it',()=>{
 assert.deepEqual([1,2,3].map(n=>showsSpread(n,'auto')),[false,false,true])
 assert.deepEqual([1,2,3].map(n=>showsSpread(n,'always')),[false,true,true])
 assert.deepEqual([1,2,3].map(n=>showsSpread(n,'never')),[false,false,false])
})

test('the text says when error bars are missing, and why',()=>{
 assert.equal(errorBarText([3,3],'auto','SD'),'Error bars: SD.')
 assert.equal(errorBarText([3,2],'auto','SD'),'Error bars: SD, only for conditions with at least 3 cultures.')
 assert.equal(errorBarText([2,1],'auto','SD'),'No error bars: no condition has 3 cultures.')
 assert.equal(errorBarText([2,1],'always','SD'),'Error bars: SD, only for conditions with at least 2 cultures.')
 assert.equal(errorBarText([3,3],'never','SD'),'')
 assert.equal(errorBarText([1],'always','SD'),'No error bars: no condition has 2 cultures.')
})

test('raw Ct, wells without a name and cautions each get their own words',()=>{
 const ct=figureLegend({...base,kind:'ct',scale:'linear'})
 assert.match(ct,/^SCN1A\. Raw Ct, not normalized; a lower Ct means more template\./);assert.doesNotMatch(ct,/ΔΔCt|Dashed line|geometric/)
 const wells=figureLegend({...base,kind:'ct',wells:12})
 assert.match(wells,/Each dot is one qPCR well \(12 wells\)/);assert.doesNotMatch(wells,/culture|n = /)
 assert.match(figureLegend({...base,cautions:['QC findings still need review']}),/\[Check before use: QC findings still need review\.\]$/)
})

test('the legend of a Ct figure says what a dot is in the chosen view, and n stays the number of cultures',()=>{
 const of=dots=>figureLegend({...base,kind:'ct',scale:'linear',dots,cultureWells:[4,4,4]})
 assert.match(of('cultures'),/Each dot is one culture \(biological replicate\), the mean of its 4 qPCR wells\./);assert.doesNotMatch(of('cultures'),/small dot/)
 assert.match(of('both'),/Each large dot is one culture \(biological replicate\), the mean of its 4 qPCR wells, which are the small dots\./)
 assert.match(of('wells'),/Each dot is one qPCR well \(technical replicate\), 4 per culture\. Horizontal lines: mean of the cultures, each counted once as the mean of its wells\. Error bars: SD of the cultures\./)
 for(const dots of ['cultures','wells','both'])assert.match(of(dots),/n = 3 cultures per condition\./)
 assert.match(figureLegend({...base,kind:'ct',dots:'wells',cultureWells:[1,1]}),/Each dot is one culture \(biological replicate\), measured in one qPCR well\./)
})

test('different controls are listed, and tests are explained',()=>{
 const text=figureLegend({...base,control:'own control',sameGroup:false,pairs:['p21 5 nM vs scrmbl 5 nM','A vs B'],markers:['* p21 5 nM: Holm-adjusted p = 0.01 versus its control.']})
 assert.match(text,/Fold change relative to the control of each condition \(2/);assert.match(text,/Controls: p21 5 nM vs scrmbl 5 nM; A vs B\./);assert.match(text,/Holm-adjusted p = 0\.01/)
})
