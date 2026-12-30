import test from 'node:test'
import assert from 'node:assert/strict'
import {loadTs} from './loadTs.mjs'
const {spreadOf,showsSpread,errorBarChoice,withErrorBars,ERROR_BAR_CHOICES,drawnExtent,holdsBackTwo,withTwo}=await loadTs('errorBars')
const {culturesPerPlace}=await loadTs('plotData')
const {foldSummary}=await loadTs('logScale')
const {cleanStyle,defaultStyle,automaticYRange}=await loadTs('plotOptions')
const {defaultPresentation,readPresentation,setErrorBars}=await loadTs('presentation')
const {readoutRows}=await loadTs('figureReadout')
const {figureLegend}=await loadTs('figureLegend')
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-12,`${a} is not ${b}`)

test('the SEM is the SD divided by the square root of the number of cultures',()=>{
 near(spreadOf([1,2,3,4],'sd'),Math.sqrt(5/3));near(spreadOf([1,2,3,4],'sem'),Math.sqrt(5/3)/2)
 assert.equal(spreadOf([1],'sem'),null);assert.equal(spreadOf([],'sd'),null)
})

test('error bars go up and down from the mean, on both axes',()=>{
 const linear=foldSummary([1,2,3],'linear');near(linear.upper,3);near(linear.lower,1)
 const sem=foldSummary([1,2,3],'linear','sem');near(sem.upper,2+1/Math.sqrt(3));near(sem.lower,2-1/Math.sqrt(3))
 const log=foldSummary([1,2,4],'log2');near(log.center,2);near(log.upper,4);near(log.lower,1)
 const logSem=foldSummary([1,2,4],'log2','sem');near(Math.log2(logSem.upper),1+1/Math.sqrt(3));near(Math.log2(logSem.lower),1-1/Math.sqrt(3))
})

test('one choice in the figure: SD, SEM or none; how many cultures it takes is kept',()=>{
 assert.deepEqual(ERROR_BAR_CHOICES,['sd','sem','none'])
 const style=defaultStyle();assert.equal(style.spread,'sd');assert.equal(errorBarChoice(style),'sd')
 const sem=withErrorBars({...style,errorBars:'always'},'sem');assert.equal(errorBarChoice(sem),'sem');assert.equal(sem.errorBars,'always')
 const none=withErrorBars(sem,'none');assert.equal(errorBarChoice(none),'none');assert.equal(none.spread,'sem')
 assert.equal(withErrorBars(none,'sd').errorBars,'auto','choosing an SD again shows it')
 assert.equal(cleanStyle({spread:'sem'}).spread,'sem');assert.equal(cleanStyle({spread:'x'}).spread,'sd')
 assert.deepEqual([2,3].map(n=>showsSpread(n,'auto')),[false,true])
})

test('hidden error bars take no room, so they cannot push a p-value out of the figure',()=>{
 const two={n:2,mean:.5,lower:.3,upper:.7}
 assert.deepEqual(drawnExtent(two,'auto'),[.5]);assert.deepEqual(drawnExtent(two,'always'),[.3,.5,.7]);assert.deepEqual(drawnExtent({...two,n:3},'never'),[.5])
 assert.deepEqual(drawnExtent({n:1,mean:2,lower:null,upper:null},'always'),[2]);assert.deepEqual(drawnExtent({n:0,mean:null,lower:null,upper:null},'auto'),[])
})

test('two cultures anywhere in a figure can get their error bars, and None stays None',()=>{
 assert.equal(holdsBackTwo([3,2],'auto'),true);assert.equal(holdsBackTwo([3,3],'auto'),false);assert.equal(holdsBackTwo([2],'always'),false);assert.equal(holdsBackTwo([2],'never'),false)
 assert.equal(withTwo({...defaultStyle(),errorBars:'never'}).errorBars,'never');assert.equal(withTwo(defaultStyle()).errorBars,'always')
 assert.deepEqual(culturesPerPlace([point(1,1),point(2,2),{...point(3,3),category:'d'},{...point(3,4),unnamed:true}]),[2,1])
})

test('the choice counts for every figure, also for a plot with its own style, and leaves the rest of that style alone',()=>{
 const own={...defaultPresentation(),plotOverrides:{a:{style:{...defaultStyle(),pointSize:7}},b:{axes:{yMin:1}}}}
 const next=setErrorBars(own,style=>withErrorBars(style,'sem'))
 assert.equal(next.plotDefaults.ct.style.spread,'sem');assert.equal(next.plotDefaults.expression.style.spread,'sem')
 assert.equal(next.plotOverrides.a.style.spread,'sem');assert.equal(next.plotOverrides.a.style.pointSize,7);assert.deepEqual(next.plotOverrides.b,{axes:{yMin:1}})
 assert.equal(own.plotDefaults.ct.style.spread,'sd','nothing is changed in place')
})

test('bars are remembered like every other appearance setting',()=>{
 assert.equal(defaultPresentation().bars,false);assert.equal(readPresentation({bars:true}).bars,true);assert.equal(readPresentation({bars:'yes'}).bars,false)
})

const point=(value,i)=>({sample:`s${i}`,run:'r',series:'s',seriesLabel:'S',category:'c',categoryLabel:'C',values:[value]})
test('the numbers beside the figure and the shared range follow the choice',()=>{
 const points=[1,2,4].map(point)
 near(readoutRows(points,'expression','log2','sem')[0].spread,2**(1/Math.sqrt(3)));near(readoutRows(points,'ct','linear','sem')[0].spread,spreadOf([1,2,4],'sem'))
 const wide=[1,1,40].map(point),range=spread=>automaticYRange(wide,'expression','linear',[],{errorBars:'auto',spread})[1]
 assert.ok(range('sd')>=range('sem'))
})

test('the legend names what the error bars are and where bars start',()=>{
 const facts={gene:'SCN1A',kind:'expression',scale:'log2',bars:true,timed:false,control:'Scrambled',sameGroup:false,references:[],shared:'',counts:[{label:'a',n:3}],errorBars:'auto',spread:'sem',threshold:null,markers:[],cautions:[]}
 assert.match(figureLegend(facts),/Bars: geometric mean, starting at 1×\. Error bars: geometric SEM \(×\/÷\)\./)
 assert.match(figureLegend({...facts,scale:'linear'}),/Bars: mean, starting at 0\. Error bars: SEM\./)
 assert.match(figureLegend({...facts,scale:'linear',spread:'sd'}),/Error bars: SD\./)
})
