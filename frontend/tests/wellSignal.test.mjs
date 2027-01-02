import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {wellRows,sampleCards}=await loadTs('plateCheck'),signal=await loadTs('wellSignal'),plots=await loadTs('plotData')

/** cultures: name -> gene -> Ct values (null = no Ct). */
function cardsOf(cultures,exclusions={}){
 let index=0
 const records=Object.entries(cultures).flatMap(([sample,genes])=>Object.entries(genes).flatMap(([assay,cts])=>cts.map(ct=>{
  const well=`${String.fromCharCode(65+Math.floor(index/24))}${index%24+1}`;index+=1
  return {run_id:'r',run_name:'Run',sample,assay,ct,well,status:ct==null?'undetermined':'detected',omit:false,measurement_id:`${sample}:${assay}:${well}`}
 })))
 const annotations=Object.fromEntries(Object.keys(cultures).map(name=>[plots.sampleKey('r',name),{...plots.suggestedMetadata(name),role:'biological'}]))
 return {records,cards:sampleCards(wellRows(records,annotations,exclusions))}
}
const good=[20,20.1,20.2,20.3],none=[null,null,null,null]
const nameOf=card=>card.sample

test('a well gave a Ct, gave none, or was left out: excluded wells are never shown as failed',()=>{
 const {records,cards}=cardsOf({'a.1':{GAPDH:[20,null,21]}},{})
 assert.deepEqual(cards[0].genes[0].wells.map(signal.signalOf),['signal','none','signal'])
 const excluded=cardsOf({'a.1':{GAPDH:[20,null,21]}},{[records[0].measurement_id]:'Bubble',[records[1].measurement_id]:'Bubble'})
 assert.deepEqual(excluded.cards[0].genes[0].wells.map(signal.signalOf),['excluded','excluded','signal'])
})

/** One control for everything, unless a test names several. */
const ticked=(references,controls=[],stability=false)=>({references,controls:controls.length?[controls]:[],stability})

test('a gene that hardly worked is one message, with what it means for the reference genes',()=>{
 const {cards}=cardsOf({'a.1':{GAPDH:good,RPL32:[35,null,null,null]},'a.2':{GAPDH:good,RPL32:none},'b.1':{GAPDH:good,RPL32:none}})
 const notices=signal.geneNotices(cards,nameOf,ticked(['GAPDH','RPL32'],['a.1','a.2']))
 assert.equal(notices.length,1)
 assert.deepEqual(notices[0].genes,[{assay:'RPL32',count:'1 of 12'}])
 assert.equal(notices[0].title,'RPL32 hardly worked: a Ct in only 1 of 12 wells.')
 assert.match(notices[0].detail,/GAPDH gave a Ct in all 12 wells, so no culture is missing\./)
 assert.match(notices[0].detail,/RPL32 is ticked as a reference gene: the app suggests these by name\. Untick it in step 2.*1 of the 2 control cultures has none\./)
 // Once it is unticked the app says so, and does not keep asking.
 const unticked=signal.geneNotices(cards,nameOf,ticked(['GAPDH'],['a.1','a.2']))
 assert.match(unticked[0].detail,/RPL32 is not used as a reference gene\./)
 assert.doesNotMatch(unticked[0].detail,/Untick/)
})

test('it is only said that a control has no Ct when that is so',()=>{
 const {cards}=cardsOf({'ctrl.1':{GAPDH:good,RPL32:[35,null,null,null]},'a.1':{GAPDH:good,RPL32:none}})
 const [weak]=signal.geneNotices(cards,nameOf,ticked(['GAPDH','RPL32'],['ctrl.1']))
 assert.match(weak.detail,/Every control has a Ct for it, but most wells do not\. Consider unticking it/)
 assert.doesNotMatch(weak.detail,/needs a Ct in every control/)
 const [unknown]=signal.geneNotices(cards,nameOf,ticked(['GAPDH','RPL32']))
 assert.match(unknown.detail,/Every control needs a Ct for it: check this in step 2/)
 // A gene ticked by hand was not suggested by its name.
 const mine=cardsOf({'ctrl.1':{GAPDH:good,MYREF:none}}).cards
 assert.doesNotMatch(signal.geneNotices(mine,nameOf,ticked(['MYREF'],['ctrl.1']))[0].detail,/by name/)
})

test('a gene that is on in some cultures is not called failed: the cultures where it worked are named',()=>{
 const off={GAPDH:good,TG:none},on={GAPDH:good,TG:good}
 const {cards}=cardsOf({'plus.1':on,'plus.2':on,'minus.1':off,'minus.2':off,'wt.1':off,'wt.2':off})
 const [notice,...rest]=signal.geneNotices(cards,nameOf,ticked(['GAPDH'],['minus.1','minus.2']))
 assert.equal(rest.length,0)
 assert.equal(notice.title,'TG: a Ct in most wells of only 2 of 6 cultures:')
 assert.deepEqual(notice.cultures.map(culture=>culture.name),['plus.1','plus.2'])
 assert.deepEqual(notice.genes.map(gene=>gene.assay),['TG'])
 assert.doesNotMatch(notice.detail,/hardly expressed/)
 assert.match(notice.detail,/expressed only there/)
 // The same for a reference gene that worked in the controls.
 const weak={GAPDH:good,RPL32:[33,null,null,null]},fine={GAPDH:good,RPL32:good}
 const [reference]=signal.geneNotices(cardsOf({'c.1':fine,'c.2':fine,'a.1':weak,'a.2':weak,'b.1':weak,'b.2':weak,'b.3':weak}).cards,nameOf,ticked(['GAPDH','RPL32'],['c.1','c.2']))
 assert.equal(reference.title,'RPL32: a Ct in most wells of only 2 of 7 cultures:')
 assert.match(reference.detail,/Every control has a Ct for it, but most wells do not\./)
})

test('a stability experiment has no controls and no fold changes, so neither is mentioned',()=>{
 const {cards}=cardsOf({'a.1':{GAPDH:good,RPL32:none,X:none},'a.2':{GAPDH:good,RPL32:none,X:none}})
 for(const notice of signal.geneNotices(cards,nameOf,ticked([],[],true)))assert.doesNotMatch(notice.detail,/control|fold change|step 2|not used as a reference/)
})

test('wells without a gene name are not presented as a gene',()=>{
 const {cards}=cardsOf({'a.1':{GAPDH:good,'Unassigned assay':none}})
 assert.deepEqual(signal.geneCoverage(cards).map(gene=>gene.assay),['GAPDH'])
})

test('a target gene that hardly worked may simply not be expressed',()=>{
 const {cards}=cardsOf({'a.1':{GAPDH:good,CDKN1A:none},'a.2':{GAPDH:good,CDKN1A:[36,null,null,null]}})
 const [notice]=signal.geneNotices(cards,nameOf,ticked(['GAPDH']))
 assert.equal(notice.title,'CDKN1A: a Ct in only 1 of 8 wells.')
 assert.match(notice.detail,/no culture is missing\. CDKN1A is hardly expressed in these cultures, or the measurement failed\./)
 assert.doesNotMatch(notice.detail,/reference gene/)
 const silent=signal.geneNotices(cardsOf({'a.1':{GAPDH:good,CDKN1A:none}}).cards,nameOf,ticked([]))
 assert.equal(silent[0].title,'CDKN1A: no Ct in any of its 4 wells.')
})

test('it is not claimed that no culture is missing when no gene shows it',()=>{
 const {cards}=cardsOf({'a.1':{GAPDH:good,RPL32:none},'a.2':{GAPDH:none,RPL32:none}})
 assert.ok(signal.geneNotices(cards,nameOf,ticked([])).every(notice=>!/no culture is missing/.test(notice.detail)))
})

test('a gene that worked, but not in every culture, names those cultures so they can be shown',()=>{
 const {cards}=cardsOf({'a.1':{GAPDH:good,SCN1A:good},'a.2':{GAPDH:good,SCN1A:none},'b.1':{GAPDH:good,SCN1A:[30,null,null,31]}})
 const [notice,...rest]=signal.geneNotices(cards,nameOf,ticked(['GAPDH']))
 assert.equal(rest.length,0)
 assert.equal(notice.title,'SCN1A: no usable Ct in 1 of 3 cultures.')
 assert.deepEqual(notice.cultures.map(culture=>culture.name),['a.2'])
 assert.equal(notice.cultures[0].key,cards.find(card=>card.sample==='a.2').key)
 assert.deepEqual(signal.geneNotices(cardsOf({'a.1':{GAPDH:good}}).cards,nameOf,ticked([])),[])
})

test('a ticked reference gene that misses single cultures says when that stops step 2',()=>{
 const {cards}=cardsOf({'a.1':{GAPDH:good,RPL32:good},'a.2':{GAPDH:good,RPL32:good},'b.1':{GAPDH:good,RPL32:none}})
 const [notice]=signal.geneNotices(cards,nameOf,ticked(['GAPDH','RPL32']))
 assert.equal(notice.title,'RPL32: no usable Ct in 1 of 3 cultures.')
 assert.match(notice.detail,/ticked as a reference gene.*Every control needs a Ct for it/)
 assert.match(signal.geneNotices(cards,nameOf,ticked(['GAPDH','RPL32'],['a.1','a.2']))[0].detail,/Every control has a Ct for it, so you can continue/)
 assert.match(signal.geneNotices(cards,nameOf,ticked(['GAPDH','RPL32'],['b.1']))[0].detail,/Untick it in step 2/)
 assert.equal(signal.geneNotices(cards,nameOf,ticked(['GAPDH']))[0].detail,'')
})

test('failed reference genes come first',()=>{
 const {cards}=cardsOf({'a.1':{GAPDH:good,AAA:none,RPL32:none,SCN1A:good},'a.2':{GAPDH:good,AAA:none,RPL32:none,SCN1A:none}})
 assert.deepEqual(signal.geneNotices(cards,nameOf,ticked(['GAPDH','RPL32'])).map(notice=>notice.key),['RPL32','AAA','SCN1A'])
})

test('with many genes the reference genes and the genes with a problem are shown first',()=>{
 const targets=Object.fromEntries(['T1','T2','T3','T4','T5','T6'].map(gene=>[gene,good]))
 const {cards}=cardsOf({'a.1':{...targets,GAPDH:good,T6:none},'a.2':{...targets,GAPDH:good}})
 const coverage=signal.geneCoverage(cards)
 assert.deepEqual(signal.geneColumns(coverage,['GAPDH'],4),{shown:['GAPDH','T1','T2','T6'],total:7})
 // Many weak genes never push the reference genes out of sight.
 const weak=cardsOf({'a.1':{A:none,B:none,C:none,GAPDH:good}}).cards
 assert.deepEqual(signal.geneColumns(signal.geneCoverage(weak),[],2).shown,['GAPDH','A'])
 assert.deepEqual(signal.geneColumns(coverage,['GAPDH'],Infinity).shown,['GAPDH','T1','T2','T3','T4','T5','T6'])
 assert.deepEqual(signal.geneColumns(signal.geneCoverage(cardsOf({'a.1':{SCN1A:good,GAPDH:good}}).cards),[],5),{shown:['GAPDH','SCN1A'],total:2})
})

test('several weak target genes are one message, not the same message many times',()=>{
 const {cards}=cardsOf({'a.1':{GAPDH:good,A:none,B:[35,null,null,null],RPL32:none},'a.2':{GAPDH:good,A:none,B:none,RPL32:none}})
 const [reference,weak,...rest]=signal.geneNotices(cards,nameOf,ticked(['GAPDH']))
 assert.equal(rest.length,0)
 assert.deepEqual(reference.genes.map(gene=>gene.assay),['RPL32'])
 assert.equal(weak.title,'2 genes gave a Ct in fewer than half of their wells:')
 assert.deepEqual(weak.genes,[{assay:'A',count:'0 of 8'},{assay:'B',count:'1 of 8'}])
 assert.match(weak.detail,/^GAPDH gave a Ct in all 8 wells, so no culture is missing\. These genes are hardly expressed/)
})

const leaveOut=(records,sample,assay)=>Object.fromEntries(records.filter(row=>row.sample===sample&&row.assay===assay).map(row=>[row.measurement_id,'No Ct']))
test('a culture whose wells were excluded is no longer reported as missing',()=>{
 const cultures={'a.1':{GAPDH:good,RPL32:good},'a.2':{GAPDH:good,RPL32:good},'b.1':{GAPDH:good,RPL32:none}}
 const {cards}=cardsOf(cultures,leaveOut(cardsOf(cultures).records,'b.1','RPL32'))
 assert.deepEqual(signal.geneNotices(cards,nameOf,ticked(['GAPDH','RPL32'],['b.1'])),[])
})
test('the wells of cultures that miss a gene can be excluded from the message, a gene that is on in some cultures cannot',()=>{
 const {cards}=cardsOf({'a.1':{GAPDH:good,TG:good},'a.2':{GAPDH:good,TG:good},'b.1':{GAPDH:good,TG:none}})
 const [notice]=signal.geneNotices(cards,nameOf,ticked(['GAPDH']))
 assert.deepEqual(notice.empty,{assay:'TG',cultures:[cards.find(card=>card.sample==='b.1').key]})
 const off={GAPDH:good,TG:none},some=cardsOf({'plus.1':{GAPDH:good,TG:good},'m.1':off,'m.2':off,'m.3':off}).cards
 assert.equal(signal.geneNotices(some,nameOf,ticked(['GAPDH']))[0].empty,undefined)
 assert.equal(signal.geneNotices(cards,nameOf,ticked([],[],true))[0].empty,undefined)
})
test('a reference gene that works in the other controls is not unticked for one failed culture',()=>{
 const {cards}=cardsOf({'c.1':{GAPDH:none},'c.2':{GAPDH:good},'c.3':{GAPDH:good},'a.1':{GAPDH:good}})
 const [{detail}]=signal.geneNotices(cards,nameOf,ticked(['GAPDH'],['c.1','c.2','c.3']))
 assert.match(detail,/1 of the 3 control cultures has none\. If you exclude these wells, the control uses the other 2\./)
 const all=cardsOf({'c.1':{GAPDH:none},'a.1':{GAPDH:good},'a.2':{GAPDH:good}}).cards
 assert.match(signal.geneNotices(all,nameOf,ticked(['GAPDH'],['c.1']))[0].detail,/Untick it in step 2/)
})
test('a control culture that was excluded is not said to have a Ct',()=>{
 const cultures={'c.1':{GAPDH:none},'c.2':{GAPDH:good},'a.1':{GAPDH:good},'a.2':{GAPDH:none}}
 const {cards}=cardsOf(cultures,leaveOut(cardsOf(cultures).records,'c.1','GAPDH'))
 assert.match(signal.geneNotices(cards,nameOf,ticked(['GAPDH'],['c.1','c.2']))[0].detail,/Every control that is still used has a Ct for it, so you can continue/)
})

test('conditions with their own control are judged per control, as in step 2',()=>{
 const {cards}=cardsOf({'e.1':{GAPDH:none,T:good},'e.2':{GAPDH:none,T:good},'f.1':{GAPDH:good,T:good},'f.2':{GAPDH:good,T:good},'x.1':{GAPDH:good,T:good}})
 const advice=controls=>signal.geneNotices(cards,nameOf,{references:['GAPDH'],controls,stability:false})[0].detail
 // Excluding would leave control e without any culture, so that is not advised.
 assert.match(advice([['e.1','e.2'],['f.1','f.2']]),/Untick it in step 2.*1 of the 2 controls has none in any culture/);assert.doesNotMatch(advice([['e.1','e.2'],['f.1','f.2']]),/If you exclude/)
 // When each control keeps a culture, excluding works.
 assert.match(advice([['e.1','f.1'],['e.2','f.2']]),/2 of the 4 control cultures have none\. If you exclude these wells, each control uses its other cultures\./)
})
test('a control without any culture left is not called complete',()=>{
 const {records}=cardsOf({'e.1':{GAPDH:good,T:good},'f.1':{GAPDH:good,T:good},'x.1':{GAPDH:none,T:good}})
 const excluded=Object.fromEntries(records.filter(r=>r.sample==='e.1'&&r.assay==='GAPDH').map(r=>[r.measurement_id,'bubble']))
 const after=cardsOf({'e.1':{GAPDH:good,T:good},'f.1':{GAPDH:good,T:good},'x.1':{GAPDH:none,T:good}},excluded).cards
 const [notice]=signal.geneNotices(after,nameOf,{references:['GAPDH'],controls:[['e.1'],['f.1']],stability:false})
 assert.match(notice.detail,/excluded in every culture of 1 of the 2 controls\./);assert.doesNotMatch(notice.detail,/you can continue/)
})
test('wells that only the instrument left out are a missing Ct, not a choice of the scientist',()=>{
 const {records}=cardsOf({'c.1':{GAPDH:good,T:good},'c.2':{GAPDH:good,T:good},'x.1':{GAPDH:good,T:good}}),annotations=Object.fromEntries(['c.1','c.2','x.1'].map(name=>[plots.sampleKey('r',name),{...plots.suggestedMetadata(name),role:'biological'}]))
 const omitted=records.map(r=>({...r,omit:r.sample==='c.1'&&r.assay==='GAPDH'})),cards=exclusions=>sampleCards(wellRows(omitted,annotations,exclusions))
 const [notice]=signal.geneNotices(cards({}),nameOf,ticked(['GAPDH'],['c.1','c.2']))
 assert.deepEqual(notice.cultures.map(culture=>culture.name),['c.1']);assert.match(notice.detail,/1 of the 2 control cultures has none/)
 const decided=Object.fromEntries(omitted.filter(r=>r.omit).map(r=>[r.measurement_id,'No Ct']))
 assert.deepEqual(signal.geneNotices(cards(decided),nameOf,ticked(['GAPDH'],['c.1','c.2'])),[])
})
