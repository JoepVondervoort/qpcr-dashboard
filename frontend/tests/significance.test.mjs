import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {stars,shortP,markText,markShare,sharedReason,significanceLegend}=await loadTs('significance')
const {readPresentation,defaultPresentation}=await loadTs('presentation')
const {resultEvidence}=await loadTs('resultEvidence')

test('stars follow the usual limits, and say so when there is no significant difference',()=>{
 assert.deepEqual([.0009,.001,.0099,.01,.049,.05,.8].map(stars),['***','**','**','*','*','ns','ns'])
})

test('a rounded p-value never crosses the limit it is judged by',()=>{
 assert.deepEqual([.0004,.0123,.0349,.0496,.05,.0504,.214,.9996].map(shortP),['< 0.001','0.012','0.035','0.0496','0.050','0.0504','0.21','1.00'])
})

test('a mark is the exact p-value, only its number, or stars, whatever fits',()=>{
 assert.equal(markText(.0123,'p',200,12),'p = 0.012');assert.equal(markText(.0001,'p',200,12),'p < 0.001')
 assert.equal(markText(.0123,'p',45,12),'0.012');assert.equal(markText(.0001,'p',45,12),'<0.001')
 assert.equal(markText(.0123,'p',20,12),'*');assert.equal(markText(.0123,'stars',200,12),'*');assert.equal(markText(.0123,'none',200,12),'')
})

test('a mark may be wider than its condition only when no neighbour has one',()=>{
 const four=['c1','t1','c2','t2']
 assert.equal(markShare(four,new Set(['t1','t2']),1),1.2)
 assert.equal(markShare(four,new Set(['t1','c2']),1),1);assert.equal(markShare(four,new Set(['t1']),2),1)
})

test('a reason that holds for every comparison is said once',()=>{
 assert.equal(sharedReason(['Same.','Same.']),'Same.')
 assert.equal(sharedReason(['Same.','Other.']),'');assert.equal(sharedReason(['Only one.']),'');assert.equal(sharedReason([]),'')
})

const entry=(changes={})=>({condition:'p21',run:'R',n:3,controlN:3,p:.012,method:'welch',corrected:6,status:'significant',reason:'',partial:false,series:'s',category:'c',...changes})
test('the legend names the test, the control, the correction and what the marks mean',()=>{
 const exact=significanceLegend([entry(),entry({condition:'p53'})],['p = 0.012','p = 0.012'])
 assert.equal(exact,'P-values: Welch’s t-test on ΔCt against the control, two-sided, Holm-corrected for 6 comparisons; all cultures come from one experiment.')
 const asStars=significanceLegend([entry({method:'paired',corrected:1})],['*'])
 assert.match(asStars,/^\* p < 0\.05, \*\* p < 0\.01, \*\*\* p < 0\.001, ns: p ≥ 0\.05\. Paired t-test on ΔCt against the control culture of the same replicate, two-sided\.$/)
 assert.equal(significanceLegend([],[]),'')
})

const result={run_id:'run',context_revision:1,sample_groups:{one:'drug',two:'drug'},samples:[{sample:'one',delta_ct:1,fold_change:2},{sample:'two',delta_ct:1.2,fold_change:2.4}],
 statistics:{method:'paired',alpha:.05,planned_comparison_count:3,batch_planned_comparison_count:9,corrected_comparison_count:4,comparisons:[{condition:'drug',status:'tested',n:2,control_n:2,p_value:.04,adjusted_p_value:.3,reason:'Because.'}]}}
const points=[{run:'run',sample:'one',series:'series',category:'day21'},{run:'run',sample:'two',series:'series',category:'day21'}]
test('a tested comparison is marked whether or not it is significant; a waiting one says why there is no p-value',()=>{
 const [tested]=resultEvidence(result,points,1)
 assert.equal(tested.status,'not_significant');assert.equal(tested.p,.3);assert.equal(tested.category,'day21');assert.equal(tested.corrected,4);assert.equal(tested.method,'paired')
 const waiting={...result,statistics:{...result.statistics,waiting:'Confirm first.',comparisons:[{...result.statistics.comparisons[0],status:'waiting',p_value:null,adjusted_p_value:null,reason:'Confirm first.'}]}}
 const [entry]=resultEvidence(waiting,points,1)
 assert.equal(entry.status,'waiting');assert.equal(entry.p,null);assert.equal(entry.reason,'Confirm first.')
})

test('two conditions at one place get no mark, because it would read as one test of all their dots',()=>{
 const crowdedResult={...result,sample_groups:{...result.sample_groups,other:'scr'}},all=[...points,{run:'run',sample:'other',series:'series',category:'day21'}]
 const [entry]=resultEvidence(crowdedResult,all,1)
 assert.equal(entry.crowded,true);assert.equal(entry.category,undefined);assert.equal(entry.p,.3)
 const [alone]=resultEvidence(crowdedResult,[...points,{run:'run',sample:'other',series:'series',category:'day4'}],1)
 assert.equal(alone.crowded,false);assert.equal(alone.category,'day21')
})

test('exact p-values are the default, and a saved choice for no markers is kept',()=>{
 assert.equal(defaultPresentation().significance,'p')
 assert.equal(readPresentation({showSignificance:false}).significance,'none');assert.equal(readPresentation({showSignificance:true}).significance,'p')
 assert.equal(readPresentation({significance:'stars'}).significance,'stars');assert.equal(readPresentation({significance:'many'}).significance,'p')
})
