import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {ctFill}=await loadTs('plateColors')
test('Ct colors use a fixed green to red scale and leave missing measurements blank',()=>{
 assert.equal(ctFill(15),'hsl(120.0 60% 85%)')
 assert.equal(ctFill(26.5),'hsl(60.0 60% 85%)')
 assert.equal(ctFill(38),'hsl(0.0 60% 85%)')
 assert.equal(ctFill(50),ctFill(38))
 assert.equal(ctFill(null),undefined)
 assert.equal(ctFill(NaN),undefined)
})

const {categoryFills}=await loadTs('plateColors')
const {defaultPresentation,seriesColor}=await loadTs('presentation')
test('conditions keep the figure hue of their series, and its time points get different tints',()=>{
 const presentation=defaultPresentation()
 const conditions=[{group:'Drug · Day 2',series:'Drug'},{group:'Control · Day 0',series:'Control'},{group:'Drug · Day 4',series:'Drug'},{group:'Drug · Day 21',series:'Drug'}]
 const first=categoryFills(conditions,['Z','A','Z'],presentation)
 const reordered=categoryFills([...conditions].reverse(),['A','Z'],presentation)
 const drug=['Drug · Day 2','Drug · Day 4','Drug · Day 21'].map(group=>first.group.get(group))
 for(const fill of drug)assert.ok(fill.startsWith(seriesColor('condition:Drug',1,presentation)))
 const strength=drug.map(fill=>parseInt(fill.slice(7),16))
 assert.ok(strength[1]-strength[0]>=30&&strength[2]-strength[1]>=30,'later time points are clearly darker')
 for(const [label,color] of first.group)assert.equal(reordered.group.get(label),color)
 for(const [label,color] of first.assay)assert.equal(reordered.assay.get(label),color)
})
test('shared palette and saved condition colors carry into the plate table',()=>{
 const presentation=defaultPresentation()
 presentation.palette='accessible'
 presentation.colors['condition:Drug']='#123456'
 const conditions=[{group:'Drug',series:'Drug'}]
 assert.equal(categoryFills(conditions,['GAPDH'],presentation).group.get('Drug'),'#1234564d')
 presentation.plotDefaults.ct.style.colorBy='condition'
 presentation.plotDefaults.ct.style.groups.Drug={outline:'#abcdef'}
 assert.equal(categoryFills(conditions,[],presentation).group.get('Drug'),'#abcdef4d')
})

test('dark text stays readable on the strongest tint of every palette color',()=>{
 const luminance=([r,g,b])=>{const c=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*c(r)+.7152*c(g)+.0722*c(b)}
 const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
 const ink=luminance(rgb('#1b2b30'))
 for(const palette of ['classic','accessible','cool']){
  const presentation={...defaultPresentation(),palette}
  const conditions=Array.from({length:8},(_,s)=>[0,7,14,28].map(day=>({group:`S${s} · Day ${day}`,series:`S${s}`}))).flat()
  for(const fill of categoryFills(conditions,[],presentation).group.values()){
   const alpha=parseInt(fill.slice(7),16)/255,mixed=rgb(fill).map(v=>255+(v-255)*alpha)
   assert.ok((luminance(mixed)+.05)/(ink+.05)>=4.5,`${palette} ${fill}`)
  }
 }
})
