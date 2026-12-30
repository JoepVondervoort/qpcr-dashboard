import { condenseWarnings, formatP, normalityLabel } from './statisticsText'
import { sharedPrefix, withoutPrefix } from './sampleNames'
import { conditionDots } from './statisticsDots'
import { sharedReason } from './significance'

export type Diagnostic ={ probability_plot?:{theoretical:number[];observed:number[];slope:number;intercept:number;r_squared:number}; status: string; p_value: number | null; reason: string }
export type GroupResult = {
  condition: string; samples: string[]; n: number; incomplete_n: number
  fold_change_mean: number | null; fold_change_sd: number | null
  is_baseline: boolean; above_threshold: boolean | null
  replicates_above_threshold: number | null; delta_ct_values?:number[]; normality: Diagnostic
}
export type StatisticalResult = {
  /** Why the p-values are held back for now. */
  waiting?: string
  planned_comparison_count?: number; /** With every gene of the same calculation. */ batch_planned_comparison_count?: number
  method: string; software: string; alpha: number; adjustment: string; family: string
  warnings: string[]; groups: GroupResult[]; control_normality: Diagnostic
  comparisons: { condition: string; n: number; control_n: number; status: string
    baseline_samples?:string[];concentration_nm?:number|null
    p_value: number | null; adjusted_p_value: number | null; reason: string
    delta_ct_difference?: number; delta_ct_ci?: number[]
    /** Of a paired test: which cultures were compared with each other, and which had no partner. */
    pairs?: [string, string][]; unpaired?: string[]; difference_normality?: Diagnostic }[]
}
const number = (value: number | null | undefined) => value == null ? '—' : String(Number(value.toPrecision(3)))
const DOT_WIDTH = 240, DOT_HEIGHT = 26

/** Cultures on a log2 axis shared by every card, with 1× marked. */
function ConditionDots({ values, domain, label }: { values: number[]; domain: [number, number]; label: string }) {
  const x = (log2: number) => 8 + (log2 - domain[0]) / (domain[1] - domain[0]) * (DOT_WIDTH - 16)
  return <svg className="condition-dots" viewBox={`0 0 ${DOT_WIDTH} ${DOT_HEIGHT}`} role="img" aria-label={`${label}: ${values.map(v => `${Number((2 ** v).toPrecision(3))}×`).join(', ') || 'no cultures'}`}>
    <line x1="8" x2={DOT_WIDTH - 8} y1={DOT_HEIGHT / 2} y2={DOT_HEIGHT / 2} stroke="var(--rule)" />
    <line x1={x(0)} x2={x(0)} y1="3" y2={DOT_HEIGHT - 3} stroke="#8d9ca1" strokeDasharray="3 2" />
    {values.map((v, i) => <circle key={i} cx={x(v)} cy={DOT_HEIGHT / 2} r="4.5" fill="var(--accent)" fillOpacity=".55" stroke="var(--accent)" />)}
  </svg>
}
const pValue = (value: number | null | undefined) => value == null ? '' : `; p\u00a0=\u00a0${formatP(value)}`

function testText(result: StatisticalResult): string {
  if (result.waiting) return result.waiting
  const planned = result.batch_planned_comparison_count ?? result.planned_comparison_count ?? result.comparisons.length
  const correction = planned > 1 ? ` The adjusted p-value takes into account that ${planned} comparisons were made (Holm).` : ''
  if (result.method === 'welch') return `Welch’s t-test (two-sided) on the ΔCt of the cultures of each condition and its control.${correction}`
  if (result.method === 'paired') return `Paired t-test (two-sided) on the ΔCt of the cultures.${correction}`
  return 'No significance test was chosen for this experiment, so there are fold changes only.'
}

export function StatisticsResults({ result }: { result?: StatisticalResult }) {
  if (!result) return <p>Calculate the fold changes to see the summary and diagnostics of each condition.</p>
  const allSmall = result.groups.length > 0 && result.groups.every(group => group.n < 3)
  const tested = result.comparisons.some(c => c.status === 'tested'), paired = result.method === 'paired'
  const common = sharedReason(result.comparisons.filter(c => c.status === 'tested').map(c => c.reason))
  // Condition-specific caveats stay visible; general method statements go in the notes.
  const condensed = condenseWarnings(result.warnings)
  const specific = (warning: string) => /fewer than three|departure from normality/i.test(warning)
  const cautions = condensed.filter(w => specific(w) && !(allSmall && /fewer than three/i.test(w)))
  const general = condensed.filter(w => !specific(w))
  // Strip only whole underscore-separated labels, so a condition keeps its readable tail ("150% day 21").
  const prefix = sharedPrefix([...result.groups.map(group => group.condition), ...result.comparisons.map(c => c.condition)]).replace(/[^_]*$/, '')
  const name = (condition: string) => withoutPrefix(condition, prefix)
  const dots = conditionDots(result.groups, result.comparisons)
  return <section className="panel statistics-results">
    <h3>Summary per condition</h3>
    <p>Arithmetic mean fold change ± SD of the cultures (charts on a log₂ axis show the geometric mean).{dots ? ' Dots: cultures on one shared log₂ scale; dashed line: 1×.' : ''} n counts cultures; their qPCR wells are averaged first.{allSmall ? ' Every condition has fewer than three cultures, so normality cannot be assessed and any test would be exploratory.' : ''}{prefix ? ` Condition names omit the shared prefix “${prefix}”.` : ''}</p>
    <div className="condition-cards">{result.groups.map(group => <article className="condition-card" key={group.condition}>
      <h4 title={group.condition}>{name(group.condition)}</h4>
      <p className="condition-value"><strong>{number(group.fold_change_mean)}×</strong> ± {number(group.fold_change_sd)} SD</p>
      {dots && <ConditionDots values={dots.values[group.condition] ?? []} domain={dots.domain} label={name(group.condition)} />}
      <p>n = {group.n}{group.incomplete_n ? ` · ${group.incomplete_n} incomplete` : ''}</p>
      <p>{group.is_baseline ? 'Control' : `${group.above_threshold ? 'Mean meets' : 'Mean below'} the effect threshold · ${group.replicates_above_threshold}/${group.n} cultures meet it`}</p>
      {!allSmall && <p className="condition-normality">Normality: {normalityLabel(group.normality.status)}{pValue(group.normality.p_value)}</p>}
    </article>)}</div>
    <h3>Comparisons with the control</h3>
    <p>{testText(result)}{common && ` ${common}`}</p>
    {!allSmall && !paired && <p>Normality of the control: {normalityLabel(result.control_normality.status)}{pValue(result.control_normality.p_value)}. {result.control_normality.reason}</p>}
    <div className="results-table-wrap"><table><thead><tr><th>Condition</th><th>Control cultures</th><th>n / control n</th>{tested && <><th>p</th><th>Adjusted p</th><th>ΔCt difference [95% CI]</th></>}<th>Result</th></tr></thead>
      <tbody>{result.comparisons.map(c => <tr key={c.condition}><td title={c.condition}>{name(c.condition)}</td><td>{c.baseline_samples?.map(name).join('; ')??'Not recorded'}</td><td>{c.n} / {c.control_n}</td>{tested && <><td>{formatP(c.p_value)}</td><td>{formatP(c.adjusted_p_value)}</td>
        <td>{number(c.delta_ct_difference)} {c.delta_ct_ci && ` [${c.delta_ct_ci.map(number).join(', ')}]`}</td></>}
        <td>{c.status === 'tested' ? (c.adjusted_p_value! < result.alpha ? 'Differs from the control. ' : 'No clear difference from the control. ') : c.status === 'waiting' ? 'No p-value yet. ' : 'Not tested. '}{c.status === 'waiting' || c.reason === common ? '' : c.reason}
          {c.pairs && <small className="tested-pairs">Pairs: {c.pairs.map(([own, control]) => `${name(own)} with ${name(control)}`).join('; ')}{c.difference_normality?.p_value != null && `. Normality of the differences: p = ${formatP(c.difference_normality.p_value)}`}</small>}</td></tr>)}</tbody></table></div>
    {cautions.length > 0 && <ul className="statistics-cautions">{cautions.map(w => <li key={w}>{w}</li>)}</ul>}
    <details className="statistics-notes"><summary>Method notes</summary><p>Comparison family: {result.family}. {result.software}.</p>
    <ul>{general.map(w => <li key={w}>{w}</li>)}</ul></details>
  </section>
}

export function StatisticsExplanation() {
  return <details className="panel methodology">
    <summary>Why these statistics, and what do they mean?</summary>
    <p>How the experiment was done decides the test, not the numbers. The app asks one question: what does replicate 1 of one condition share with replicate 1 of another? “Nothing specific” gives Welch’s t-test, “the same day, passage or donor” gives a paired t-test. For anything else, such as repeated measurements over time or several factors, it shows fold changes without p-values.</p>
    <details open><summary>1. What counts as a replicate?</summary>
      <p>A culture is a separately prepared sample, such as a separately transfected cell-culture well: a biological replicate. qPCR wells filled from the same culture are technical replicates. Their Ct values are averaged first, so two cultures measured in four qPCR wells each give n = 2, not 8.</p>
      <p>The app reads the cultures from the names or from the plate. It cannot know whether that is right, so p-values wait until you confirm it. Changing the split takes them away again.</p>
    </details>
    <details><summary>2. How are ΔCt, ΔΔCt and fold change calculated?</summary>
      <p>ΔCt = mean target Ct − mean of the reference genes' mean Ct. Every selected reference gene must be present. ΔΔCt subtracts the mean ΔCt of the control cultures chosen for that condition. Doses stay separate in summaries and tests. Fold change = 2^(−ΔΔCt), assuming comparable amplification efficiencies consistent with this method.</p>
      <p>Reference Ct means are averaged arithmetically, corresponding to a geometric mean of relative quantities under those assumptions. The historical LAD081 workbook instead takes a geometric mean of Ct numbers; new results can therefore differ. The arithmetic mean of fold changes also differs from exponentiating the mean ΔΔCt.</p>
      <p>A single control culture need not equal 1×. Their average ΔCt defines zero ΔΔCt; their arithmetic mean fold change need not equal exactly 1×.</p>
    </details>
    <details><summary>3. Why test ΔCt rather than fold changes?</summary>
      <p>Exponentiation makes fold changes asymmetric. Tests here compare the ΔCt of the cultures and keep the variation of both the treatment and the control. Fold change communicates effect size. A negative treatment-minus-control ΔCt difference indicates higher normalized expression.</p>
    </details>
    <details><summary>4. What does the normality check tell me?</summary>
      <p>Shapiro–Wilk checks compatibility with a normal distribution. It requires at least three observations and is not informative for constant data. With small samples, a large p-value is weak evidence about distribution shape; it does not prove normality. With two cultures, normality is reported as not assessable.</p>
      <p>Welch’s test assumes this for the ΔCt of each condition, a paired test for the differences within the pairs. The app shows the check but never switches to another test because of it.</p>
    </details>
    <details><summary>5. Which test, and why the Holm correction?</summary>
      <p>Welch’s t-test compares the means of two groups of separate cultures without assuming that they vary equally. When all cultures come from one batch, a p-value says how clear the difference is in this experiment, not whether it would return in a repeat.</p>
      <p>A paired t-test looks at the difference between each culture and its partner in the control. It fits when replicate 1 of every condition shares a day, passage or donor: what all cultures of that day have in common then no longer counts as noise. Partners have the same biological unit when you filled it in, and otherwise the same replicate number. A culture without a partner is left out of the test and named.</p>
      <p>Both need at least two cultures (or pairs) per condition. With fewer than three, treat the result as a first look.</p>
      <p>Each condition is compared with its control. Holm correction accounts for multiple comparisons. When one gene is calculated, the family contains that gene's comparisons. When all genes are calculated together, it contains every planned comparison of every gene in that run. Unestimable planned comparisons remain in the family conservatively. Separate batches and runs are not corrected together automatically.</p>
    </details>
    <details><summary>6. What do p-values, confidence intervals and the hit threshold mean?</summary>
      <p>A p-value measures how incompatible the observed contrast is with equal population means under the model. It is not the probability that the saRNA works. Adjusted p &lt; 0.05 is evidence under the stated assumptions; a larger p does not demonstrate no effect.</p>
      <p>The individual 95% confidence interval describes uncertainty in a treatment-minus-control mean ΔCt difference. It is not a simultaneous interval across all comparisons. SD in the chart describes the spread between cultures, not confidence in the mean.</p>
      <p>The adjustable 1.5× threshold is a screening effect criterion. Crossing it does not establish statistical significance or reproducibility. The dashboard separately reports the mean crossing and the number of cultures crossing.</p>
    </details>
    <details><summary>7. Missing data, exclusions and reproducibility</summary>
      <p>H₂O, water and no-template control labels are suggested as technical controls. Their raw measurements are preserved, but they are left out of fold changes, controls and statistics. Roles can be overridden in setup when a label was misclassified. Missing or undetermined Ct values are never replaced by zero. A sample missing a required reference has no normalized result. Every control culture must be complete. Sample exclusions apply only to a saved analysis; raw uploads remain intact. Exclusion reasons and settings are retained in analysis history.</p>
      <p>Do not combine instrument runs as if they were independent experiments. Positive-control failure needs a protocol-specific success rule; this release does not infer that rule or declare controls passed automatically.</p>
    </details>
    <details><summary>8. Confirming, QC review and results that are out of date</summary><p>P-values are shown after you confirm how the replicates were read and what they share. Confirming changes no number; another answer needs another test, so the app calculates again. Cultures that share a biological unit cannot be counted separately in Welch’s test.</p><p>Technical-control signals and large Ct ranges between qPCR wells are review flags, not diagnoses. Well exclusions and restorations need reasons and are retained in an audit trail. Previewing an exclusion does not save results or perform inferential tests. Changing mappings, design or well exclusions makes previous results stale; rebuilding creates new versions. The overview selects one coherent settings profile per run instead of silently mixing analyses made with different reference genes or controls.</p></details>
    <p>Method references: <a href="https://www.gene-quantification.de/miqe.html" target="_blank" rel="noreferrer">MIQE reporting guidance</a>, <a href="https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.shapiro.html" target="_blank" rel="noreferrer">Shapiro–Wilk</a>, <a href="https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.ttest_ind.html" target="_blank" rel="noreferrer">Welch’s t-test</a>, <a href="https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.ttest_rel.html" target="_blank" rel="noreferrer">paired t-test</a>, <a href="https://www.statsmodels.org/stable/generated/statsmodels.stats.multitest.multipletests.html" target="_blank" rel="noreferrer">multiple-comparison methods</a>.</p>
  </details>
}
