import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'
const {calculatesAgain,confirmationMessage}=await loadTs('confirmation')
const result=(status,changes={})=>({context_revision:3,statistics:{method:'welch',comparisons:[{status}],...(status==='waiting'?{waiting:'Another run waits.'}:{})},...changes})

test('only another test asks for a new calculation, and only when nothing else would change with it',()=>{
 assert.equal(calculatesAgain([result('tested')],3,'paired'),true);assert.equal(calculatesAgain([result('tested')],3,'independent'),false)
 assert.equal(calculatesAgain([result('tested')],4,'paired'),false,'these results were out of date already');assert.equal(calculatesAgain([result('tested')],3),false)
})

test('the message after confirming says what is really on screen',()=>{
 assert.match(confirmationMessage([result('tested')],3,'independent'),/The p-values are in the figures/)
 assert.match(confirmationMessage([result('tested')],4,'paired'),/Calculate again to see the p-values/)
 assert.match(confirmationMessage([result('waiting')],3,'independent'),/Another run waits/)
 assert.match(confirmationMessage([result('waiting')],3),/what do your replicates share/)
 assert.match(confirmationMessage([result('not_tested')],3,'independent'),/No comparison could be tested/)
 assert.equal(confirmationMessage([],3,'independent'),'Replicates confirmed.');assert.equal(confirmationMessage([result('not_tested')],3,'none'),'Replicates confirmed.')
})
