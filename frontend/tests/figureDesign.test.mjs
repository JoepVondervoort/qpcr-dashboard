import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs as load} from './loadTs.mjs'
const {seriesDodge,spreadLabels,flowLegend,pointOffsets,edgeRoom,MAX_TIME_SLOT,TIME_DOT_SLOT}=await load('figureLayout')
const {figureTheme,figureFrame,FIGURE_THEMES}=await load('figureTheme')
const {readoutRows}=await load('figureReadout')
const {conditionDots}=await load('statisticsDots')
const {palettes,readPresentation,defaultPresentation,setSharedY,plotKey}=await load('presentation')

test('bars from different series never overlap; line markers sit close together',()=>{
 for(const n of [1,2,3,5]){
  const {offsets,barWidth}=seriesDodge(n,140,true)
  assert.equal(offsets.length,n)
  for(let i=1;i<n;i++)assert.ok(offsets[i]-offsets[i-1]>=barWidth,'adjacent bars are at least one bar width apart')
  assert.ok(offsets[n-1]-offsets[0]+barWidth<=140,'all bars of one time point fit in its slot')
 }
 assert.deepEqual(seriesDodge(1,140,false).offsets,[0])
 const narrow=seriesDodge(6,20,true)
 for(let i=1;i<6;i++)assert.ok(narrow.offsets[i]-narrow.offsets[i-1]>=narrow.barWidth,'narrow slots still never overlap')
 assert.ok(narrow.offsets[5]-narrow.offsets[0]+narrow.barWidth<=20,'and stay inside their time slot')
 const line=seriesDodge(2,140,false)
 assert.ok(line.offsets[1]-line.offsets[0]<=16,'dodged just enough to separate error bars')
})

test('direct labels keep their order, separate by a minimum gap and stay in bounds',()=>{
 assert.deepEqual(spreadLabels([40,120,200],14,0,240),[40,120,200],'labels already apart do not move')
 const crowded=spreadLabels([100,104,101],14,0,240)
 const order=[0,2,1]
 for(let i=1;i<order.length;i++)assert.ok(crowded[order[i]]-crowded[order[i-1]]>=14-1e-9)
 const edge=spreadLabels([236,238],14,0,240)
 assert.ok(Math.max(...edge)<=240&&Math.abs(edge[1]-edge[0])>=14-1e-9)
})

test('legend items flow left to right and wrap when the row is full',()=>{
 assert.deepEqual(flowLegend([100,100,100],250,10),{items:[{x:0,row:0},{x:110,row:0},{x:0,row:1}],rows:2})
 assert.deepEqual(flowLegend([400],250,10),{items:[{x:0,row:0}],rows:1},'an over-long item gets its own row')
 assert.deepEqual(flowLegend([],250,10),{items:[],rows:0})
})

test('every figure style prints its text at the size it promises, at both widths',()=>{
 for(const name of FIGURE_THEMES)for(const preset of ['single','double']){
  const theme=figureTheme(name),{units,mm}=figureFrame(theme,preset),pt=Math.min(...Object.values(theme.text))/units*mm*72/25.4
  assert.ok(pt>=theme.format.pt-.02,`${name} ${preset}: ${pt.toFixed(2)} pt`)
 }
 assert.equal(figureTheme('unknown').name,'screen')
})

test('the general styles keep 8 pt; the journals use their own column widths and 7 pt',()=>{
 for(const name of ['screen','journal'])assert.deepEqual(figureTheme(name).format,{single:85,double:180,pt:8})
 assert.deepEqual(['nature','science','cell'].map(name=>[figureTheme(name).format.single,figureTheme(name).format.double,figureTheme(name).format.pt]),[[89,183,7],[57,121,7],[85,174,7]])
 for(const name of FIGURE_THEMES){const theme=figureTheme(name);assert.equal(theme.yAxisLine,true);assert.equal(theme.tickDirection,'out')}
 assert.deepEqual(FIGURE_THEMES.map(name=>figureTheme(name).journal),[undefined,undefined,'Nature','Science','Cell Press'],'only these ask to check the author guide')
 assert.equal(figureTheme('screen').grid,true);assert.equal(figureTheme('journal').grid,false)
})

test('neighbouring colors of the default palettes differ clearly, also in lightness or hue for color-blind readers',()=>{
 // Checked with the palette validator; a changed color must be validated again.
 assert.deepEqual(palettes.classic.colors,['#008f96','#c2572f','#8f81e8','#8d2b6c','#9d9542','#57479e','#cf7184'])
 assert.deepEqual(palettes.cool.colors,['#2456a6','#009197','#9e7be1','#892d74','#416407','#7788ed'])
})

const obs=(series,category,time,value)=>({sample:`${series}${category}${value}`,run:'r',series,seriesLabel:`S ${series}`,category,categoryLabel:`Day ${time}`,time,unit:'day',values:[value],source:'',replicate:''})
test('the readout summarises each series and time point in time order',()=>{
 const rows=readoutRows([obs('a','day:21',21,0.25),obs('a','day:21',21,1),obs('a','day:0',0,1),obs('b','day:0',0,2)],'expression','log2')
 assert.deepEqual(rows.map(row=>[row.series,row.category]),[['a','day:0'],['a','day:21'],['b','day:0']])
 const day21=rows[1]
 assert.ok(Math.abs(day21.center-0.5)<1e-12,'geometric mean');assert.equal(day21.n,2)
 assert.ok(Math.abs(day21.spread-2**Math.SQRT2)<1e-9,'×/÷ factor is 2^SD of log2 values')
 const ct=readoutRows([obs('a','day:0',0,20),obs('a','day:0',0,22)],'ct','linear')
 assert.equal(ct[0].center,21);assert.ok(Math.abs(ct[0].spread-Math.SQRT2)<1e-12,'Ct spread is the sample SD')
})

test('statistics dots turn ΔCt into log2 fold changes against each condition\'s own control',()=>{
 const group=(condition,values,is_baseline=false)=>({condition,is_baseline,delta_ct_values:values,samples:values.map((_,i)=>`${condition}.${i+1}`)})
 const dots=conditionDots([group('base',[5,7],true),group('treated',[3,4]),{condition:'empty',is_baseline:false}],[{condition:'treated',baseline_samples:['base.1','base.2']}])
 assert.deepEqual(dots.values.base,[1,-1]);assert.deepEqual(dots.values.treated,[3,2]);assert.deepEqual(dots.values.empty,[])
 assert.ok(dots.domain[0]<-1&&dots.domain[1]>3)
 const own=conditionDots([group('ctrl A',[10,10],true),group('A',[8]),group('ctrl B',[6,6],true),group('B',[5])],[{condition:'A',baseline_samples:['ctrl A.1','ctrl A.2']},{condition:'B',baseline_samples:['ctrl B.1','ctrl B.2']}])
 assert.deepEqual(own.values,{'ctrl A':[0,0],A:[2],'ctrl B':[0,0],B:[1]},'controls are never pooled')
 assert.equal(conditionDots([group('x',[1])],[]),null,'no control means no fold changes')
 const part=conditionDots([group('ctrl',[10,10,40],true),group('A',[8])],[{condition:'A',baseline_samples:['ctrl.1','ctrl.2']}])
 assert.deepEqual(part.values.A,[2],'a control culture left out for this condition does not count')
 const failed=conditionDots([{condition:'ctrl',is_baseline:true,samples:['ctrl.1','ctrl.2','ctrl.3'],delta_ct_values:[10,10]},group('A',[8])],[{condition:'A',baseline_samples:['ctrl.1','ctrl.2']}])
 assert.deepEqual(failed.values.A,[],'which cultures the values belong to is unknown, so no dots are drawn')
 const partOfItself=conditionDots([{...group('ctrl',[5,5,8],true),baseline_samples:['ctrl.1','ctrl.2']}],[])
 assert.deepEqual(partOfItself.values.ctrl,[0,0,-3],'a control is set against the cultures that define its 1×')
 const legacy=conditionDots([{condition:'base',is_baseline:true,delta_ct_values:[5,7]},{condition:'treated',is_baseline:false,delta_ct_values:[3]}],[{condition:'treated'}])
 assert.deepEqual(legacy.values.treated,[3],'results saved without control names have one shared control')
})

test('every culture gets its own visible dot, evenly spread around the middle',()=>{
 assert.deepEqual(pointOffsets(1,30,4),[0])
 const three=pointOffsets(3,40,4)
 assert.equal(three[1],0);assert.equal(three[0],-three[2]);assert.ok(three[2]-three[1]>=8,'dots of three cultures do not overlap')
 const many=pointOffsets(20,40,4)
 assert.ok(many.at(-1)<=20&&many[0]>=-20,'many dots stay inside their slot')
})

test('figure theme is stored with the presentation and validated',()=>{
 assert.equal(defaultPresentation().figureTheme,'screen')
 assert.equal(readPresentation({figureTheme:'journal'}).figureTheme,'journal')
 assert.equal(readPresentation({figureTheme:'neon'}).figureTheme,'screen')
})

test('sharing the y-axis keeps every per-plot axis choice except the shared flag',()=>{
 const key=plotKey('expression','ACTA1')
 const base={...defaultPresentation(),plotOverrides:{[key]:{axes:{...defaultPresentation().plotDefaults.expression.axes,yScale:'linear',yLabel:'Custom'}},[plotKey('ct','ACTA1')]:{axes:{...defaultPresentation().plotDefaults.ct.axes,yMin:15}}}}
 const next=setSharedY(base,'expression',true)
 assert.equal(next.plotDefaults.expression.axes.sharedY,true)
 assert.equal(next.plotOverrides[key].axes.sharedY,true);assert.equal(next.plotOverrides[key].axes.yScale,'linear');assert.equal(next.plotOverrides[key].axes.yLabel,'Custom')
 assert.equal(next.plotOverrides[plotKey('ct','ACTA1')].axes.sharedY,false,'other quantities are untouched')
 assert.equal(base.plotDefaults.expression.axes.sharedY,false,'the input is not mutated')
})

test('the first and last time point keep room for every series and every culture',()=>{
 for(const count of [1,2,4,8])for(const size of [2,4.2,8]){
  const outermost=Math.max(...seriesDodge(count,MAX_TIME_SLOT,false).offsets)+Math.max(...pointOffsets(3,TIME_DOT_SLOT,size))+size
  assert.ok(edgeRoom(count,false,size)>=outermost,`${count} series, dots of ${size}`)
  const {offsets,barWidth}=seriesDodge(count,MAX_TIME_SLOT,true)
  assert.ok(edgeRoom(count,true,size)>=Math.max(...offsets)+barWidth/2)
 }
})
