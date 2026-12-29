import assert from 'node:assert/strict'
import test from 'node:test'
import {loadTs} from './loadTs.mjs'

const {excelName,fetchFile}=await loadTs('download')

test('the Excel file is named after the experiment, without its old extension or characters that files cannot have',()=>{
 assert.equal(excelName('svh002 plate 1.xls'),'svh002 plate 1 - results.xlsx')
 assert.equal(excelName('ΔCt α/β: "test"'),'ΔCt α_β_ _test_ - results.xlsx')
 assert.equal(excelName('  '),'qPCR - results.xlsx')
})
test('a saved calculation has its date in the name, so that it does not look like the current results',()=>{
 assert.equal(excelName('svh002','2026-11-08T11:34:00+00:00'),'svh002 - results 2026-11-08.xlsx')
})
test('a refused download gives the reason of the workbench instead of a broken file',async()=>{
 const refused=async()=>new Response(JSON.stringify({detail:'Calculate them first.'}),{status:409})
 await assert.rejects(fetchFile('/x',refused),/Calculate them first\./)
 const broken=async()=>new Response('<html>',{status:502})
 await assert.rejects(fetchFile('/x',broken),/HTTP 502/)
 const fine=async()=>new Response('content')
 assert.equal(await (await fetchFile('/x',fine)).text(),'content')
})
