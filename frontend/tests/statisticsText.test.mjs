import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {correctedCount,correctionText,foldText,thresholdText}=await loadTs('statisticsText')

test('the correction counts the comparisons that were tested',()=>{
 const stats={planned_comparison_count:2,batch_planned_comparison_count:8,corrected_comparison_count:2,comparisons:[{},{}]}
 assert.equal(correctedCount(stats),2)
 assert.equal(correctionText(stats),' The adjusted p-value is corrected for the 2 comparisons that could be tested in this calculation (Holm).')
 assert.equal(correctionText({...stats,corrected_comparison_count:1}),'');assert.equal(correctionText({...stats,corrected_comparison_count:0}),'')
})

test('a result of an earlier version says what its correction counted',()=>{
 const older={planned_comparison_count:2,batch_planned_comparison_count:8,comparisons:[{},{}]}
 assert.equal(correctedCount(older),8)
 assert.equal(correctionText(older),' The adjusted p-value is corrected for all 8 planned comparisons, tested or not (Holm).')
 assert.equal(correctedCount({planned_comparison_count:3,comparisons:[{}]}),3);assert.equal(correctedCount({comparisons:[{},{}]}),2)
})

const group=(changes={})=>({is_baseline:false,n:3,incomplete_n:0,fold_change_mean:1.8,fold_change_sd:.2,above_threshold:true,replicates_above_threshold:3,...changes})
test('a condition without a fold change is not called below the threshold',()=>{
 const none=group({fold_change_mean:null,fold_change_sd:null,above_threshold:false,replicates_above_threshold:0})
 assert.equal(foldText(none),null);assert.equal(thresholdText(none),'No fold change for this gene; the reason is in the table below')
 // The control without a Ct has no 1× either.
 assert.equal(thresholdText({...none,is_baseline:true}),'Control, without a usable result for this gene')
})

test('a fold change is compared with the threshold as before',()=>{
 assert.deepEqual(foldText(group()),{mean:'1.8×',spread:'± 0.2 SD'});assert.deepEqual(foldText(group({n:1,fold_change_sd:null})),{mean:'1.8×',spread:''})
 assert.equal(thresholdText(group()),'Mean meets the effect threshold · 3/3 cultures meet it')
 assert.equal(thresholdText(group({above_threshold:false,replicates_above_threshold:1})),'Mean below the effect threshold · 1/3 cultures meet it')
 assert.equal(thresholdText(group({is_baseline:true})),'Control')
})
