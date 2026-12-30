import {SIGNIFICANCE_CHOICES,type Significance} from './significance'

/** Exact p-values, stars or neither above the conditions of every fold-change figure. */
export function SignificanceSelect({value,onChange}:{value:Significance;onChange:(value:Significance)=>void}) {
 return <label className="error-bar-select">P-values<select aria-label="P-values in all figures" title="Holm-adjusted p-value of each condition against its control. Stars: * < 0.05, ** < 0.01, *** < 0.001." value={value} onChange={event=>onChange(event.target.value as Significance)}>{Object.entries(SIGNIFICANCE_CHOICES).map(([choice,label])=><option key={choice} value={choice}>{label}</option>)}</select></label>
}
