/** What follows when the scientist confirms the replicates: a new calculation or not, and what is true to say afterwards. */
import {analysisStale} from './concentrations'
import {needsOtherTest,type Answer} from './replicateQuestion'
import type {AnalysisResult} from './types'

/** Another test needs new results. Results that were out of date already are left to the scientist: more would change than the test. */
export const calculatesAgain=(results:AnalysisResult[],revision:number,answer?:Answer)=>answer!==undefined&&needsOtherTest(results,answer)&&!results.some(result=>analysisStale(result,revision))

/** Read from the results as the server gives them after confirming, so that it never promises p-values that are not there. */
export function confirmationMessage(results:AnalysisResult[],revision:number,answer?:Answer):string {
 const done='Replicates confirmed.',comparisons=results.flatMap(result=>result.statistics?.comparisons??[])
 if(!comparisons.length||answer==='none')return done
 if(results.some(result=>analysisStale(result,revision)))return `${done} Calculate again to see the p-values.`
 if(comparisons.some(comparison=>comparison.status==='waiting'))return answer===undefined?`${done} One question is left before the p-values: what do your replicates share?`:`${done} ${results.find(result=>result.statistics?.waiting)?.statistics?.waiting??''}`.trim()
 return comparisons.some(comparison=>comparison.status==='tested')?`${done} The p-values are in the figures and the table.`:`${done} No comparison could be tested; the reasons are below the figures.`
}
