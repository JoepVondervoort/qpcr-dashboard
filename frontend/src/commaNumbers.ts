// Mirrors backend/qpcr_engine/comma_numbers.py: "0,5" is 0.5, but "2,50" can be 2.5, or number 2 beside 50.

// "0,5" has one meaning. "0,50" has two: nobody needs that last zero, so it can be number 0 beside 50.
const BELOW_ONE=/^-?0,\d*[1-9](?:e[+-]?\d+)?$/i
const DECIMAL=/^\d+,\d+(?:e[+-]?\d+)?$/i,THOUSANDS=/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/
// A number right behind a letter, a point, a # or one of these words counts something: "LNP0,5 nM", "day 0,5 nM".
const BEFORE_A_COUNT=/(?:[a-z.#]|(?<![a-z0-9])(?:days?|dag(?:en)?|div|dpt|hpt|dpi|hpi|hours?|hrs?|uur|uren|weeks?|wks?|weken|months?|maand(?:en)?|mins?|minutes?|minuten|secs?|seconds?|time|time\s*points?|tp|[dhtwpn]|no|nr|number|rep(?:licate)?s?|passages?|plates?|wells?|runs?|batch(?:es)?|lots?|exp(?:eriment)?s?|rounds?|cycles?|stages?|samples?|cultures?|clones?|donors?|groups?|guides?)[\s_:=.#+/-]*)$/i

/** `clear`: the only thing it can mean, or null when it can be one of `options`. `alone`: the one number that earlier versions read. */
export type CommaReadings={clear:number|null;options:number[];alone:number}
/** before: the name up to the number. first: the number before the comma can stand alone ("day 2,50"), else the one behind it ("2,50 nM"). */
export function commaReadings(number:string,before:string,first=false):CommaReadings {
 const part=first?number.slice(0,number.indexOf(',')):number.slice(number.lastIndexOf(',')+1),alone=Number(part),decimal=Number(number.replace(',','.'))
 if(BELOW_ONE.test(number)&&!BEFORE_A_COUNT.test(before))return {clear:decimal,options:[decimal],alone}
 const whole=[...(DECIMAL.test(number)?[decimal]:[]),...(THOUSANDS.test(number)?[Number(number.replace(/,/g,''))]:[])]
 // Nobody writes 0 as "00": "5,00 nM" has one meaning, "5,0 nM" can also be number 5 without the drug.
 const options=[...new Set([...whole,...(first||alone>0||part==='0'?[alone]:[])])]
 return {clear:whole.length>0&&options.length===1?options[0]:null,options,alone}
}
