import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs as load} from './loadTs.mjs'
const {readPresentation,orderedAssays,reorderAssays,seriesColor,plotKey,applyPlotOptions,effectivePlotOptions,defaultPresentation}=await load('presentation')
const {resultEvidence}=await load('resultEvidence')
test('presentation validates stored colors and preserves hidden assay order while reordering',()=>{
 const prefs=readPresentation({palette:'bad',colors:{one:'#123456',two:'red'},order:['B','B','A'],favorites:['A',7]})
 assert.equal(prefs.palette,'classic');assert.deepEqual(prefs.colors,{one:'#123456'})
 assert.deepEqual(prefs.favorites,['A']);assert.deepEqual(orderedAssays(['A','B','C'],prefs.order),['B','A','C'])
 assert.deepEqual(reorderAssays(['A','B','C','D'],'A','C'),['B','C','A','D'])
 assert.deepEqual(reorderAssays(['A','B'],'unknown','A'),['A','B'])
 assert.equal(seriesColor('one',0,prefs),'#123456')
})
const result={run_id:'run',context_revision:1,sample_groups:{one:'drug',two:'drug'},samples:[{sample:'one',delta_ct:1,fold_change:2},{sample:'two',delta_ct:1.2,fold_change:2.4}],statistics:{method:'welch',alpha:.05,comparisons:[{condition:'drug',status:'tested',n:2,control_n:2,adjusted_p_value:.003,reason:'Exploratory with small n'}]}}
const points=[{run:'run',sample:'one',series:'series',category:'day21'},{run:'run',sample:'two',series:'series',category:'day21'}]
test('current fully displayed groups get a place for their p-value; stale and partial groups do not',()=>{
 const evidence=resultEvidence(result,points,1)[0]
 assert.equal(evidence.status,'significant');assert.equal(evidence.category,'day21');assert.equal(evidence.p,.003)
 const historical=resultEvidence(result,points,2)[0];assert.equal(historical.status,'historical');assert.equal(historical.category,undefined)
 const partial=resultEvidence(result,points.slice(0,1),1)[0];assert.equal(partial.partial,true);assert.equal(partial.category,undefined)
 const split=resultEvidence(result,[points[0],{...points[1],category:'day28'}],1)[0];assert.equal(split.category,undefined)
})
test('raw p-values and descriptive mode cannot generate a p-value in the figure',()=>{
 const descriptive={...result,statistics:{...result.statistics,method:'descriptive'}}
 assert.equal(resultEvidence(descriptive,points,1)[0].status,'not_tested')
 const corrected={...result,statistics:{...result.statistics,comparisons:[{...result.statistics.comparisons[0],p_value:.001,adjusted_p_value:.2}]}}
 assert.equal(resultEvidence(corrected,points,1)[0].status,'not_significant')
 assert.equal(resultEvidence(corrected,points,1)[0].p,.2)
})

test('per-plot settings, shared quantity defaults and style propagation have explicit scope',async()=>{
 const {defaultPlotOptions}=await load('plotOptions')
 let prefs=defaultPresentation(),options=defaultPlotOptions()
 options.axes.yMax=10;options.style.pointSize=6
 const expression=plotKey('expression','T'),ct=plotKey('ct','T')
 prefs=applyPlotOptions(prefs,expression,'expression',options,'plot')
 assert.equal(effectivePlotOptions(prefs,expression,'expression').axes.yMax,10)
 assert.equal(effectivePlotOptions(prefs,ct,'ct').axes.yMax,null)
 const shared=defaultPlotOptions();shared.axes.sharedY=true
 prefs=applyPlotOptions(prefs,expression,'expression',shared,'axes')
 assert.equal(effectivePlotOptions(prefs,expression,'expression').axes.sharedY,true)
 assert.equal(effectivePlotOptions(prefs,expression,'expression').style.pointSize,6)
 assert.equal(effectivePlotOptions(prefs,ct,'ct').axes.sharedY,false)
 shared.style.barOpacity=.8
 prefs=applyPlotOptions(prefs,expression,'expression',shared,'style')
 assert.equal(effectivePlotOptions(prefs,ct,'ct').style.barOpacity,.8)
 assert.equal(effectivePlotOptions(prefs,expression,'expression').axes.sharedY,true)
 const restored=readPresentation(JSON.parse(JSON.stringify(prefs)))
 assert.deepEqual(restored,prefs)
})
test('invalid stored options are sanitized and invalid editor axes are rejected',async()=>{
 const {cleanAxes,cleanStyle,axisErrors,defaultAxes,colorGroup}=await load('plotOptions')
 assert.equal(cleanAxes({yMin:10,yMax:1,yTick:-1}).yMin,null)
 assert.equal(cleanStyle({pointSize:100,groups:{bad:{point:'url(x)',bar:'#123456'}}}).pointSize,8)
 assert.deepEqual(cleanStyle({groups:{bad:{point:'url(x)',bar:'#123456'}}}).groups,{bad:{bar:'#123456'}})
 assert.ok(axisErrors({...defaultAxes(),yMin:10,yMax:1},true).length)
 assert.ok(axisErrors({...defaultAxes(),xMin:0},false).length)
 assert.ok(axisErrors({...defaultAxes(),xMin:0,xUnit:'day',spacing:'proportional'},true,'hour').length)
 assert.ok(axisErrors({...defaultAxes(),yMin:0,yMax:10,yTick:.01},true).length)
 assert.equal(colorGroup({run:'one',sample:'A',seriesLabel:'condition',data:[{confluency:'100%'}]},'confluency').key,'100%')
 assert.notEqual(colorGroup({run:'one',sample:'A'},'sample').key,colorGroup({run:'two',sample:'A'},'sample').key)
})

test('settings saved before the filled dots keep every choice, but not the old hollow default',()=>{
 const old={palette:'cool',plotDefaults:{ct:{style:{pointFilled:false,pointSize:6}},expression:{style:{pointFilled:false}}},plotOverrides:{x:{style:{pointFilled:false,lineWidth:3}}}}
 const read=readPresentation(old)
 assert.equal(read.plotDefaults.ct.style.pointFilled,true);assert.equal(read.plotDefaults.ct.style.pointSize,6);assert.equal(read.plotOverrides.x.style.pointFilled,true);assert.equal(read.plotOverrides.x.style.lineWidth,3)
 const chosen=structuredClone(read);chosen.plotDefaults.ct.style.pointFilled=false
 assert.equal(readPresentation(JSON.parse(JSON.stringify(chosen))).plotDefaults.ct.style.pointFilled,false,'a hollow dot chosen now is kept')
 assert.equal(read.exportNotes,false);assert.equal(readPresentation({exportNotes:true}).exportNotes,true)
})

test('error bars are automatic unless chosen otherwise',async()=>{
 const {cleanStyle,automaticYRange}=await load('plotOptions')
 assert.equal(cleanStyle({}).errorBars,'auto');assert.equal(cleanStyle({errorBars:'always'}).errorBars,'always');assert.equal(cleanStyle({errorBars:'x'}).errorBars,'auto')
 const two=[1,4].map((value,i)=>({sample:`s${i}`,run:'r',series:'s',category:'c',values:[value]}))
 const wide=automaticYRange(two,'expression','log2',[],{errorBars:'always',spread:'sd'}),tight=automaticYRange(two,'expression','log2',[],{errorBars:'auto',spread:'sd'})
 assert.ok(wide[1]>tight[1]&&wide[0]<tight[0],'an axis makes no room for error bars that are not drawn')
})

test('what a dot of a Ct figure shows is remembered; anything unknown becomes the culture mean',()=>{
 assert.equal(defaultPresentation().ctDots,'cultures')
 for(const ctDots of ['cultures','wells','both'])assert.equal(readPresentation({ctDots}).ctDots,ctDots)
 for(const ctDots of [undefined,'dots',7,'toString'])assert.equal(readPresentation({ctDots}).ctDots,'cultures')
})
