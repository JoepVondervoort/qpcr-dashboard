# User guide

This guide describes the views, settings and calculation conventions of the qPCR
Analysis Workbench. For installation, see [INSTALL.md](../INSTALL.md).

## Contents

1. [Importing data](#1-importing-data)
2. [Experiments and the Gene explorer](#2-experiments-and-the-gene-explorer)
3. [Samples and experimental design](#3-samples-and-experimental-design)
4. [Normalization](#4-normalization)
5. [Reference-gene stability](#5-reference-gene-stability)
6. [Quality control](#6-quality-control)
7. [Viewing results](#7-viewing-results)
8. [Statistics](#8-statistics)
9. [Figures](#9-figures)
10. [Exports](#10-exports)
11. [Versions and recalculation](#11-versions-and-recalculation)

**Words used here and in the workbench**

| Word | Meaning |
|---|---|
| gene | What one primer pair or assay measures. *Target genes* are the genes you study; *reference genes* correct for the amount of cDNA. |
| condition | What was done to the cells, for example `75 nM p21`, including dose and time point. |
| culture | One separately grown culture well: a biological replicate. The number of cultures is **n**, and each culture is one dot in a figure. |
| qPCR well | One well of the qPCR plate. Several qPCR wells of one culture are technical replicates; they are averaged and never add to n. |
| control | The condition, or time point, that another condition is compared with. The control defines 1×. |
| run | One instrument run, or several plates that you combined into one run. |

## 1. Importing data

**Supported files.** CSV, XLSX/XLSM and legacy XLS files that contain Ct/Cq
results, as exported by the qPCR software for each plate. Ct values are not called
from fluorescence curves. Workbooks assembled by hand, such as a lab notebook with
Ct tables copied from several plates, are not imported: they lack the run
information that keeps plates apart. Upload the original export of each plate
instead.

**Decimal commas and semicolons.** With European settings Excel writes 28,53 instead of 28.53 and
puts semicolons between the columns of a CSV file. Both are read, also when a Ct is stored as
text in a workbook. A file with commas between the columns *and* inside the Ct values is
refused, because the two cannot be told apart: save it as .xlsx. A Ct that is not clearly one
number, such as 28.5,3, counts as no Ct, and the import notes name its well. Versions before 0.2.3 read such a
text Ct as 2853 without a warning: if an older experiment shows Ct values in the hundreds or
thousands, upload its file again.

**QuantStudio workbooks.** The importer reads the instrument result sections that
carry run metadata and skips derived calculation tabs. Repeated result sections are
kept as separate runs. The LAD081 example workbook imports as 560 measurements in
two 384-well runs of 280 measurements each; its per-gene calculation tabs are not
used as input. QuantStudio 5 exports saved in the older XLS format (for example the
LAD080 plates) import the same way; their amplification and melt-curve tabs are not
used. A file with an unsupported layout produces an error message rather than an
empty experiment.

**Exports without sample names.** Many exports do not say which sample is in which
well: the sample names are empty, or one name such as "Plate 2" is used for the whole
plate. These files still import, and the workbench reads the layout from the plate
itself (see [Numbered samples](#numbered-samples)). Give the samples their real names
under **Plate layout** to see your conditions (see [Plate layout](#plate-layout)).

**Measurement states.** Undetermined, missing, invalid and instrument-omitted
measurements stay distinguishable after import. The plate map uses the 96-well or
384-well format that the export states. When it states none, wells outside the 96 positions
show that it is a 384-well plate.

**Importing.** Choose **+ Upload results** at the top left (or **Upload your first results** in an
empty workspace), or drag export files from your file manager and drop them anywhere
in the workbench window. Files you choose or drop are added to a list; remove one
with its **×**. Enter a project name and choose **Create project and import**. One
file becomes one experiment: the workbench detects its instrument runs and opens the
raw Ct overview straight away, before any analysis setup. Run cards switch between
runs without combining their measurements. If a file with the same name was imported
before, you are told so; importing it again creates a separate experiment. The
original files are stored unchanged.

**Several files at once.** The workbench cannot tell whether several files are
separate experiments or plates of one experiment, so it asks **How do these files
belong together?** and imports nothing until you choose:

- **Separate experiments**: one experiment per file, each named after its file, for
  example a week of unrelated runs. The files are imported one after another and the
  experiment list opens. A file that cannot be imported stays in the upload panel with
  the reason; the others are kept.
- **One experiment, each plate its own run**: each plate is normalized to the control
  samples on that same plate.
- **One experiment, plates in one combined run**: the plates form one run that shares
  its controls, for example when day 0 is on one plate and days 21 and 28 are on
  another. Each sample's ΔCt still uses the target and reference wells of its own
  plate; only the control comes from another plate. Plates are compared directly,
  without inter-run calibration, so plate-to-plate differences are part of the result.

Plates that arrive later are added with **Add plates** under **Details**, at the top right
of the experiment, either as a separate run or into an existing run. Choose the files there, or drop them
on **Add plates**: files dropped anywhere else start the upload of a new experiment.
Saved results become out of date until you recalculate. The plate a measurement came
from is kept: the plate map has
a plate selector, and QC findings are reviewed per plate. Two safeguards apply. A
plate that is already in the experiment is refused. Plates are not combined when the
same sample is measured for the same gene on both, because that would
pool its wells across plates; keep such plates as separate runs. A name that covers
more wells than one sample's replicates, such as one placeholder name for every well,
does not count as a sample here: such plates can be combined, and **Plate layout**
then asks for the real names on each plate.

## 2. Experiments and the Gene explorer

**Experiments** lists every import across all projects. You can search by
experiment, file name, project or run; filter by project, QC concerns or incomplete
analysis; and sort by upload date or name. Dates are upload dates. The workbench does
not infer a run date from a file name.

- Culture counts are the distinct cultures within each run, not wells.
- QC and analysis badges reflect the current saved setup. Partly calculated and
  out-of-date analyses are shown separately.
- **Key changes** shows the three genes with the largest fold change in either
  direction. Controls are not counted.
- The **Analysis** column names reference-gene stability experiments. **Stability
  experiment? Open it to answer** marks an experiment whose type question is open
  (see [Reference-gene stability](#5-reference-gene-stability)).

**Gene explorer** shows one gene across every experiment and run, with time points
aligned in columns. Each value comes from that run's own saved analysis and
control. Runs and experiments are shown side by side and never pooled.

An experiment can be renamed with **Rename**. The original file name is kept as
provenance and the rename is recorded.

## 3. Samples and experimental design

**Set up analysis**, at the top right of an experiment, opens three steps:
**Check samples**, **Choose comparisons** and **Review & calculate**.
Each step opens when you save the one before it, with the button at the bottom: **Save and go
to step 2**, then **Save and go to step 3**. The optional plate editor is under
**Experiment settings & plate assignments** in the sample check; a direct link appears
when sample assignments need attention. Results tabs are hidden
while setting up and are available through **Back to results**.

### Numbered samples

When an export names no samples, the workbench looks for the pattern on the plate.
Technical replicates agree within a few tenths of a cycle, so the Ct values show which
wells belong together: two wells side by side, two stacked, or a 2 × 2 square. Ct values
above 32 are left out of this judgement, because late wells scatter by chance. The
workbench then numbers the samples so that one number is one sample in every gene:

- **Genes in bands of rows** (every gene in its own block of rows, the same samples in
  each): samples are numbered left to right through each band, so Sample 27 is the same
  position in every gene. A second gene in a few positions of another gene's band takes
  the numbers of those positions.
- **Genes one after the other** (one gene's samples continue on the next rows): the
  first block of every gene is Sample 1, the second Sample 2, and so on.

A sample's number is its position, and it never shifts: if position 6 is a control,
the samples are 1–5 and 7–12. Plates of one run that share numbers therefore stay
matched, and nothing you answer renumbers anything.

Positions without any Ct before the first or after the last sample, and blocks outside
the pattern without any Ct, are named NTC. Other blocks outside the pattern keep no name
and are left out until you name them; the notice says which.

**Wells for you to decide.** Some wells could be either a control or a sample, and only
you know which:

- wells with only a late Ct (above 32): a no-template control with a primer dimer, or a
  sample with very little template;
- a position without any Ct between samples: a no-template control, or a failed sample.

The workbench leaves them unnamed (out of the analysis) and asks: **No-template
controls**, or the sample whose place they hold (for example **Sample 12**). A question
stays open until all its wells have a name. Renaming the samples from a list waits until
these questions are answered, so that your names line up with the right samples.

When the pattern is clear, the workbench numbers the samples as the file is imported
and says so above the results. When it is not sure (the wells do not agree like
replicates, neighbouring samples are as similar as the replicates, or genes have
different numbers of samples), it shows its guess and the reasons, and does nothing
until you choose **Use this guess** or **Set up the layout myself**. A plate on which
every well has one placeholder name gets the same offer.

If numbering cannot be applied, for example when the plates of a combined run cannot be
told apart, the file still imports and the message says what to do: import the plates
again with **One experiment, each plate its own run**, or name the samples under
**Plate layout**.

The export says nothing about conditions, so numbered samples form one group, **All
samples**: each gene shows the mean ± SD of all samples. To see your conditions, choose
**Give the samples their names**. **Rename samples** lists Sample 1, Sample 2 … in order;
paste one name per line, ending each with `.1`, `.2`, `.3` for the biological replicates
of a condition (for example `Ctrl.1`). The tool warns when one name is given to several
samples, because their wells would become one sample. **Undo numbering** gives the
wells back their names from the export.

### Plate layout

The plate layout says which sample is in which well. Exports that already name every
sample need nothing here. The workbench asks for a layout in three situations, shown
above the plate map:

- **Wells without a sample name.** They are left out of the analysis until you name
  them. When no well of a run is named, nothing can be normalized yet.
- **One name on more wells than one sample's replicates.** Technical replicates are
  two to four wells per gene. When several conditions each have one name on more wells,
  the workbench splits them into cultures (see **Biological replicates** below). When it
  cannot, or when one name such as "Rb005" covers the whole plate, name the separate
  samples, or choose **They are replicates of one sample** if that is what they are.
  Normalization waits until you do one or the other.
- **The same sample and gene on two plates of a combined run.** Give the sample a
  different name on one of the plates; wells are never pooled across plates.

**Biological replicates.** Often every well of a condition has the same name, while the
wells are separate cultures that were each pipetted into a few qPCR wells. On import, the
workbench reads such a name as cultures of 4 qPCR wells each, from their position on the
plate, and names them `.1`, `.2`, `.3`. Twelve wells of `75 nM p21` become 3 cultures.
Each culture is one point in the figures, and the number of cultures is n.

This is an assumption, and the workbench says so above the results until you answer. The answer is one click, and **Check** opens the
details:

- **This is correct** confirms it, together with the question about the significance test below it
  (see [Statistics](#8-statistics)). Fold changes do not wait for this; p-values do, because they
  depend on n.
- **Change the replicates** sets another number of qPCR wells per culture for a condition,
  lets you move individual wells in the plate layout, or undoes the split. Changing the
  split withdraws the confirmation for that condition, and takes the p-values away until you
  confirm again.

Names whose wells do not divide evenly are left for you to name. More than 6 cultures under
one name are offered, never assumed. Names that already end in a replicate number are not
split.

There are four ways to name samples. Each shows the result on the plate as a draft;
**Save layout** keeps it.

- **Rename samples.** Lists the samples on the plate in order and replaces them with
  names pasted one per line, in every well of each sample. This is the quickest way to
  name [numbered samples](#numbered-samples).

- **Fill from a list.** Paste the sample names in pipetting order, one per line, and
  choose how many wells one sample occupies (for example 2 stacked, 3 side by side or
  a 2 × 2 block) and the numbering direction. With **Start the list again for every
  gene**, the same list fills each gene's block of wells, as in plates where every
  gene has its own band of rows. The fill applies to the selected wells, or to every
  well when nothing is selected, and skips wells that are technical controls. Name
  the control wells first if the export leaves them unnamed.
- **Paste a plate grid.** Copy a plate layout from Excel, one cell per well, and paste
  it. Row letters and column numbers may be included; empty cells are left as they
  are.
- **Name selected wells.** Drag across the plate, or click a row letter or column
  number, to select wells, then type a name. Shift-click extends the selection and
  Ctrl-click adds wells. **Use the instrument's names** restores the selected wells.

Wells are coloured by sample (or by gene) so that each sample reads as one patch, and
the list under the plate shows how many wells each sample has per gene. The
instrument's own name stays visible for every renamed well, in the plate map and in
**Plate & samples**. Saving a layout makes saved results out of date; well
exclusions are kept because they identify the well, not the sample name. Excluded cultures and
controls follow their wells to the new name. When it is not clear which wells were meant, the
workbench asks you to choose again; this also applies to analyses saved by earlier versions,
which did not record the wells.

### Sample mapping

**Sample mapping.** The workbench suggests a condition, time point and biological
replicate for each sample name. A final `.N` is read as the biological replicate
number, separate from the condition and the day or hour. The LAD081 100% and 150%
series are recognized across days 0, 21 and 28. Confluency and the HDFn, HeLa and
AF22 cell-line naming conventions are recognized; other cell lines appear as
**Not annotated** until you assign them.

**Cell line and confluency.** A cell line or confluency that you fill in under **Individual
samples & optional fields** becomes part of the condition: p21 in HeLa and p21 in HEK293 are
**HeLa · p21** and **HEK293 · p21** in the setup, the calculation, the figures and the exports.
Every condition in **Check samples** is one condition everywhere. A name that already
says it, such as `IMR90_p21`, stays as it is.

Time points are read from spellings such as `day 0`, `Day21`, `d7`, `72h` and
`48 hpt`, and also when the day is attached with an underscore (`_day0`,
`__day21`). Names without a time point, as in experiments measured on a single
day, stay conditions without a time axis. A decimal comma is read when it has one meaning: `0,5 h` is
half an hour. `1,5 h` can be 1.5 hours, or number 1 at 5 hours, and `day 3,1` can be day 3.1, or day 3
with number 1. The time point then stays empty, and **Check samples** says what it can be and shows a
field to fill it in. Versions before 0.2.5 read `0,5 h` as 5 hours and `day 1,5` as day 1. Results with
such a time point are marked out of date, as for doses (see **Concentrations** under
[Normalization](#4-normalization)). A label after the replicate number, as
in `day 21.2 RS`, is read as part of the condition: replicate 2 of "… RS" at day 21,
a series separate from the samples without the label.

**Replicate numbers after `_`, `-` or a space.** Older names often count replicates
as `LAD046_LNP4_50_1`, `LAD046_LNP4_50_2`, `Apt 44 1-2` or `IMR90 2`. Such a number
can also be a dose or a sample number, so it is never applied without your answer.
**Check samples** lists every group of names in one run that differ only in a
short run of consecutive final numbers (`_1, _2` or `_3, _4`, at most six). Tick the
groups whose names are replicates of one condition, then choose **Save and go to step 2**: a ticked
`LAD046_LNP4_50` group becomes that condition with replicates 1 and 2, and unticked
names stay their own conditions. Any other guess in a name, such as a time point
read from `d7`, is shown next to its group. The answers are saved and not asked
again. The selected interpretations and your other sample edits are saved together. The workbench never asks about
doses such as `_50, _100`, time points such as `day 2`, `Week 2` or `30 min 1`,
plates, runs or dates, a name without a sibling, or names that already end in `.N`.

**Check samples** shows what was read from the file, for each run separately. One sentence
sums up the design, for example "6 conditions, each with 2 cultures. Each culture was measured
in 4 qPCR wells per gene." Compare it with your own plan: only you know whether these are
separate cultures. The part that all sample names share is shown once and left out below.

- **The table** has one row per culture under its condition. Each dot is one qPCR well, placed
  as on the plate: a filled dot gave a Ct, an open dot gave none, a crossed-out dot is excluded.
  Beside the dots are the mean Ct and how many wells it rests on, such as **2 of 4**. Editing
  a treatment or concentration applies to every culture of that condition. When you gave one
  culture its own dose under **Individual samples & optional fields**, the field says **mixed**
  and each culture shows its own dose.
- **The qPCR plate** beside the table shows the same wells, with lines between cultures and
  conditions and the genes named beside their rows. Click a culture to see its wells, or a
  well to see its culture.
- **Genes to look at** are summed up above the table. A reference gene with a Ct in fewer than
  half of its wells gets one message with what to do about it. Weak target genes share one message: they
  may simply not be expressed. A gene that is missing in single cultures names those cultures,
  and a gene that worked in only some cultures names the ones where it did.
- With more than five genes, the reference genes come first, then genes with a missing Ct.
  **Show all … genes** shows the rest.
- **Excluding wells.** An excluded well is not used in the calculation; its measurement is kept.
  There are three ways:
  - **Exclude wells** above the plate: click wells, or drag across several, give a reason, and
    choose **Exclude**. Use this for wells of several cultures.
  - Click a culture, then **Exclude…** beside one of its genes.
  - **Exclude these … wells** in the message about a gene: every well without a Ct in the
    cultures it names.

  The excluded wells are listed above the table with their reasons. **Include again** undoes it.
  Exclusions are saved at once, unlike the other edits in this step. Results that were already
  calculated change only when you recalculate.
- **Mastermix or water wells between the samples.** Wells named MM, H2O or similar are
  recognized as controls and never count; they need no exclusion. When such a well carries a
  sample name, excluding it is enough to calculate. To keep it as a control, name it MM under
  **Plate layout**.
- A run without a single named sample is listed too, with a link to **Plate layout**.

A missing Ct is never filled in. The number of cultures is read from the sample names; it does
not prove that they are biologically independent.

Expand **Individual samples & optional fields** for individual corrections, sample
roles, cell lines, time points, replicate labels and biological-unit IDs. Search
and filter by run, select samples, then use the bulk tools that appear. Edits and
name-interpretation answers remain a draft until **Save and go to step 2** succeeds.
A failed save keeps the edits available to retry. **Discard edits** restores the
saved assignments.

- Mappings are stored per run and sample, so the same label on two runs can have a
  different day, unit or biological identity.
- Give every culture a condition. Leave no-template controls ungrouped.
- A condition cannot mix control and treatment samples.
- To exclude a culture from the analysis, enter a reason. Clearing the
  reason restores it. The original upload and measurements are never changed.
- Cultures are only paired in a test when you say that they belong together (see
  [Statistics](#8-statistics)). Lines in time-course figures connect condition means only.

**Technical controls.** Water, no-template, mastermix-only and no-RT labels (for
example H2O, H₂O, H2O_1, H20, water, NTC, mm, mastermix, -RT and noRT) are recognized
as technical controls. A "gene" measured only in such wells, such as a mastermix
well whose target is also called "mm", is not offered as a target. They remain in the upload
and the raw plate and table, but are excluded before normalization,
condition summaries and statistical tests. Check the inferred roles and
correct any misclassification. A technical control cannot be what conditions are
compared with unless you change its role.

**About the experiment.** Under **Advanced settings** in **Choose comparisons** you can record what
time is measured from, what one replicate is, and why you chose these reference genes. This is
optional. The notes are saved with each result and stand in the Excel file, so changing them later
asks for a new calculation. The title of the time axis can be changed too, for example to "Days after
transfection".

## 4. Normalization

In **Choose comparisons**, select the instrument run if there is more than one,
choose the comparison-control group, and confirm the visible reference genes.
Common reference genes (for example GAPDH, ACTB, RPL32, TBP, C1ORF43 and 18S rRNA)
are suggested, including names with primer-set numbers such as “GAPDH 1”. Use the
references specified in your protocol.

Each reference choice shows how many included samples have no usable Ct for that
gene. Name-based suggestions do not validate reference-gene stability. Every
selected reference must have a Ct in **every control culture that is used**. When one has
none, step 2 stops and asks you to decide:

- **Exclude these … wells**: the control then uses its other cultures, and the message says how
  many. This is offered only when at least one control culture is left.
- Untick the reference gene, for example when it failed on the whole plate.
- Choose another control.

A target gene without a Ct in one control culture is asked about in the same way, but stops
nothing: only that gene gets no fold change until you decide. In a time course, a gene without a Ct in
half of the control cultures or more is compared with a later time point instead, when one has it in
every culture; the message says so. No Ct can also mean that the gene is hardly expressed, so exclude
those wells only when the measurement failed. Results, figures and the
Excel file say which control cultures were used.

Missing measurements in treatments are listed in the table. Those cultures get no fold change, and
the others are calculated. When no culture of a condition has a Ct for every selected reference
gene, the table says that the whole condition gets no fold change: using fewer reference genes may
then help. The app never silently drops a reference gene or a failed control culture. A reference gene
that failed is still suggested by its name: **Check samples** warns about it, and you untick it here.

**What each condition is compared with.** The table has one row per condition. Its
**Compare with** choice is the control that defines 1× for that condition. The workbench
fills it in where the names make it clear:

- day-0 samples, or scrambled samples (`scrambled`, `scrmbl`, `scrb`) when there is no day 0;
- from the same cell line and confluency, when these are filled in;
- at the same concentration, when the control was measured at several concentrations;
- `CMV - DOX` for `CMV + DOX`: the same name with a minus instead of a plus.

Every row can be changed. **Compare treatments with** above the table fills in all rows at
once. **Several conditions or individual samples…** chooses control samples one by one. A
condition used as a control defines its own 1×, so it cannot be compared with another
condition at the same time. A row without a clear control is left empty for you to choose.
QC / no-template controls cannot be comparison controls.

**Concentrations.** Explicit molar units in sample names (for example `50nM`, `150 nM` or
`0.05 µM`) are read into **Concentration (nM)** in **Check samples**, where you can correct
them. Bare numbers without units are not guessed as concentrations. A decimal comma is read when it
has one meaning: `0,5 nM` is 0.5 nM. `2,50 nM` can be 2.5 nM, or number 2 at 50 nM, and the 0 in
`day 0,5 nM` or `0,50 nM` can be a day or a number. The dose then stays empty, and **Check samples**
says what it can be and asks you to fill it in. The name itself stays as you typed it; a dose it does
not show is added behind it. Versions before 0.2.4 read `0,5 nM` as 5 nM. Results with such a dose are
marked out of date. If the dose was also saved in **Check samples**, you are asked to check it there
before you can calculate again. A concentration is optional. You may compare a condition with a control at another concentration, or of another
cell line; the table, the result and its exports then say so.

**Save and go to step 3** saves the comparison choices in the experiment without
calculating results. They are restored when the experiment is reopened, as long
as its samples, well exclusions and test have not changed. The final
**Review & calculate** screen shows the genes, references, significance test and
control of each condition. **Calculate expression** explicitly creates a new
saved result; previous calculations remain in History.

**Replicates and significance test**, below the table, asks what the replicates share; the answer
decides the test (see [Statistics](#8-statistics)). You can also calculate first and answer later. The
fold-change threshold and the exclusion of whole cultures are under **Advanced settings**.

Condition summaries, figures and tests keep doses separate, including
when their condition or series labels are otherwise identical. Holm correction
still covers all tested comparisons across concentrations and target genes.
Exports retain each sample's concentration and the controls actually used. Older
saved results that used one shared control across doses are marked out of date;
recalculating creates a new version and leaves the historical calculation intact. The same
holds for saved results that put cultures of two cell lines or confluencies in one condition.

By default every non-reference gene in the run is calculated. Clear that option to
analyze a single target gene. Each target with a valid result is saved as its own
analysis version. A target whose control is incomplete keeps its raw Ct panel,
with the reason normalization was not possible.

**Targets not detected in the control.** Some genes are not expressed in the
control, for example a neuronal marker in day-0 fibroblasts. When a target is not
detected in every control sample, the workbench normalizes it to the first later
time point of the same series at which it is detected in every sample. Earlier time
points get no fold change for that gene. The figure, its readout and its exports
say which control was used and why. This needs time points in the sample mapping;
without them, or when no later time point qualifies, the target is reported as not
normalizable. A missing reference gene in the control is never handled this way. When
conditions have different controls, a control that lacks the target affects only the
conditions compared with it; they get no fold change, with the reason.

**Partly detected wells.** When only some qPCR wells of a culture are detected,
its mean uses the detected wells. The readout beside the figure lists these samples
under **Wells**, and the plotted-data export includes the detected and total well
counts.

**Calculation**

- The qPCR wells of a culture are averaged. They do not increase n.
- With several reference genes, the reference value is the arithmetic mean of their
  Ct means. Under the standard equal-efficiency assumption this equals the geometric
  mean of their quantities. The workbench does not take a geometric mean of Ct
  values, so results differ from the `GEOMEAN`-of-Ct formula in the historical
  LAD081 Excel workbook.
- Every selected reference gene must be present for a sample to receive a
  normalized result.
- 1× is the mean ΔCt of the control cultures chosen for the condition. This differs from
  normalizing to a single control sample.
- Measurements from different runs are never combined, and cultures
  are not pooled automatically. Plates are only analyzed together when you combine
  them into one run, and a sample's wells are never pooled across plates.
- Assay efficiencies are not estimated or applied. Notes on reference-gene
  validation and assay efficiency can be saved with an analysis.

The screening threshold (default 1.5×, adjustable) marks conditions with a large
mean fold change. Crossing it is separate from statistical evidence.

## 5. Reference-gene stability

Some experiments do not measure expression. They test which candidate reference genes
stay stable across the samples and conditions of a study. Such a plate has no target
gene, control or fold change. The result is the raw Ct of each candidate gene per
condition, and a ranking of their stability.

**Experiment type.** The workbench asks **Is this a reference-gene stability
experiment?** in two cases:

- A name mentions housekeeping genes, `hkg`, gene stability, reference genes or geNorm,
  and at least two reference genes were measured. (A bare "stability", as in mRNA
  stability experiments, is not enough.) This can be the experiment's name, the
  uploaded file or the instrument's own file.
- At least four recognized reference genes were measured, and they are at least twice
  as many as the other genes.

The question lists its reasons, and nothing changes until you answer. The
**Experiment type** switch under **Experiment settings & plate assignments**
in **Check samples** changes the answer at any time. Saved expression results are kept.

**Setup.** A stability experiment uses **Check samples** and any needed plate
corrections, followed by **Review & calculate**. It skips comparison controls and
fold-change normalization. **Show stability results** opens the results. Name the samples
with their conditions as usual, for example `AF22 day 7.1`. Numbered samples are
compared as one group, **All samples**, until you name them.

**No sample names in the file?** When the plate shows a clear pattern, the figures and the
ranking use the sample numbers read from it straight away, and say so above the summary.
Check the pattern: if it puts wells of different samples together, the ranking is wrong.
Nothing is saved until you choose **Number the samples**. Without a clear pattern you see
how much the Ct of each gene varies between wells, but no ranking: the workbench must
first know which wells hold the same sample.

**Genes compared.** Recognized reference genes are compared by default. When fewer than
two are recognized, all genes are compared. Tick a target gene to see how it behaves, or
untick a gene that was not measured in every sample. The choice is saved with the
experiment.

**What the results show.**

- A summary in words: the most stable pair, the least stable gene, how many reference
  genes are enough, and which genes move with the condition.
- **Ct of each gene across samples.** Each dot is one sample: the mean Ct of its
  qPCR wells, coloured by condition. The line is the median, the band spans the middle
  half of the samples, and the SD stands under each gene. Hover a dot to follow that
  sample through every gene. A sample with a high Ct in every gene had less RNA; its
  genes are not unstable.
- **geNorm stability (M)** and **How many reference genes?** (pairwise variation).
- A table that gives for each gene the number of samples, the mean Ct, the SD of Ct,
  the shift between condition means, the same shift relative to the most stable genes,
  and geNorm M. **Ct per sample (table)** lists every sample's values.
- **Ct per condition** (or **Ct per gene** when there is one group): the usual Ct figure for
  every compared gene, with export. **Dots show** switches these between culture means and single
  qPCR wells (section 9).
  Other genes on the plate are listed below them.

**Calculations.** Omitted, excluded and undetermined wells are left out of a sample's
mean. The SD and the condition shift use every sample measured for that gene. geNorm M
and pairwise variation use only the samples measured for every compared gene; the
other samples are listed. Ct differences are read as log₂ ratios, which assumes 100%
amplification efficiency.

- **geNorm M** (Vandesompele et al., 2002) is a gene's mean SD of Ct differences with
  every other compared gene. The least stable gene is dropped and M recalculated until
  two genes remain; these two share rank 1. M below 0.5 is typical of stable genes in
  similar samples, and M below 1 in mixed samples (Hellemans et al., 2007).
- **Pairwise variation V n/n+1** is the SD of the change in the normalization factor
  (the mean Ct of the n most stable genes) when the next gene is added. Below 0.15 the
  extra gene adds little. The cut-off is a guide, not a rule.
- **SD of Ct** above 1 cycle is inconsistent in BestKeeper (Pfaffl et al., 2004). A
  sample with less RNA raises every gene's SD. geNorm compares genes within each
  sample, so such input differences cancel.
- **Shift relative to the most stable genes** subtracts each sample's mean Ct of the
  two most stable genes (for those two, the other one) before comparing condition
  means. A gene that shifts more than one cycle this way changes with the condition.
  Do not use it as the reference for those conditions. With only two genes compared,
  a shift cannot be attributed to either, so none is flagged.

**Exports.** Each figure downloads as SVG or 600 dpi PNG in the chosen figure style, and
**Copy legend text** gives a text to paste under it. **Ct per sample (CSV)** and **Download
table (CSV)** give the numbers for a spreadsheet.

## 6. Quality control

Quality checks are computed from the original measurements. Two situations are
flagged:

- signal detected in a technical control, and
- a Ct range above the review threshold (default 1 cycle, adjustable) between the qPCR
  wells of one culture.

These flags are prompts for review. They are not automatic contamination diagnoses
or universal acceptance limits.

Flags that share one likely cause (same run, plate, sample and type) are grouped
into a single finding, for example "H2O · signal in 9 genes". In a combined run,
each plate's controls form their own finding, such as "H2O on LAD080_3 · signal in
10 genes". Each finding has two actions:

- **Save exclusions** excludes the selected wells. Each well needs a reason, and the
  audit note is composed from them. Restoring a well asks for a reason as well.
- **Mark as reviewed** records one note for every flag in the finding. The signal
  itself stays visible.

**Preview exclusion effect** compares the normalized sample values with and without
the proposed exclusions, without saving a new analysis or changing the statistics.
All exclusions, restorations and review notes remain in the audit trail.

The QC list can be filtered by unresolved or reviewed findings, control signals or
spread between qPCR wells, and searched by sample or gene. Technical controls stay visible
when you filter by time point or condition.

## 7. Viewing results

An experiment has five tabs: **Plate & samples**, **Overview**, **All genes**,
**Statistics** and **History**. A new import opens on **Plate & samples**.

**Plate & samples** shows what the workbench read from the file, so you can check that
it reads the plate as you meant it before relying on any result. A line at the top
counts wells, genes, cultures, conditions, control wells and wells without a sample
name. Three views show the same wells:

- **Plate**: every well with its Ct, coloured by condition, sample, gene or Ct. Select a
  well to see its sample, condition, replicate, cell line and name in the export; the
  sample's other wells are outlined on the plate and listed with their Ct. A well without a
  Ct is open. Lines separate conditions, cultures and genes. Wells in an open QC finding are
  ringed.
- **Table**: one row per well and gene, with Ct, sample, condition, time, replicate,
  cell line and notes (control, excluded, no sample name). Filter it by well, sample,
  gene, condition or cell line, and download it as CSV.
- **Cell culture**: from culture to qPCR wells. Every condition stands next to the control it
  is compared with, grouped by dose where they share one. Each circle is one culture, with its
  qPCR wells and mean Ct per gene beside it. Click a circle for its full name, cell line, time
  point and the Ct of every well. The controls are the ones chosen in **Choose comparisons**;
  before that they are suggested from the names. A culture you left out is marked as excluded from
  the calculation. The view does not draw a culture plate, because
  the file does not say where a culture was grown. Control wells such as water and wells without
  a sample name are listed below.

**Change samples** opens **Plate layout**; **Change conditions** opens **Check samples**. Import notes are collected at the bottom, with repeated notes counted once.

**Things to check.** One line above the results counts what needs your attention, for
example **3 things to check**, and shows the most urgent point with a button that resolves
it, such as **Recalculate results** when results are out of date. **Check** opens the whole
list: how the replicates were read and what they share, open QC findings, sample names and
changes that are not calculated yet. Most points can be answered there, without leaving
the results.

**Overview** starts with the chart of one gene. Choose another one under **Gene**, or click a
cell in the heatmap below. Beside the chart are the numbers it shows: the fold change
×/÷ SD or SEM (or Ct ± SD) and n of each condition, the reference genes, the control, and any open
QC findings. The tabs above the chart switch to Target Ct, Reference Ct, QC review and
Statistics for the same gene.

**How was this calculated?** Click a dot, or open this line below the chart, to follow one
culture from its wells to its fold change with your own numbers:

1. the Ct of every qPCR well and their mean, with the wells that were left out and why;
2. the mean of the reference genes, when there are several;
3. ΔCt, the ΔCt of the control, ΔΔCt and the fold change;
4. how the cultures of the condition become the line or bar in the chart.

Choose any other culture from the list. If the steps do not give the saved fold change
exactly, the panel says so.

**Heatmap.** Below the chart, one table shows every gene. Switch between **Fold change** and
**Raw Ct**.

- Each control stands before the conditions compared with it, and is labelled *control*.
- A gene that was not detected in its control is compared with a later time point; that cell
  says *own control*.
- Fold-change cells show the geometric mean of the cultures, coloured around 1×. Missing,
  uncalculated and out-of-date results look different. A † marks out-of-date cells when only
  some results are out of date.
- Raw Ct cells average the qPCR wells of each culture and then the cultures. Omitted wells
  and saved exclusions are left out. Darker means a lower Ct.
- Values are shown with two significant figures; the tooltip gives the exact value.
  n is shown once per column, and a cell is marked only when its n differs.
- **Order → Largest change first** sorts genes by effect size. Genes without any expression
  result are listed below the table.
- Clicking a cell shows that gene and condition in the chart. **Show all conditions** returns
  to the full chart.

**All genes** shows every gene as a panel in a grid, for expression or raw Ct. Click a dot, or
**ΔΔCt** at the top of a panel, to open the calculation of that gene below the panel.

- Drag a panel's **⠿** handle to reorder panels. Arrow buttons and arrow keys work
  as alternatives. **Undo reorder** and **Reset plot order** restore earlier orders.
- Pin frequently used genes, show **Pinned genes only**, or search by gene name.
  These preferences are stored per experiment in your browser and do not affect the
  data or saved analyses.
- **Same y-axis for all genes** gives every panel one shared range. The number of columns is
  under **View options**. The line above the grid says what one dot is, and under **Raw Ct** you
  choose it with **Dots show** (section 9). The **Reading guide** beside it lists which control each condition is compared with.

**Figure builder** (next to **Explore** on the Overview) combines the expression, target Ct
and reference Ct figures of the selected genes in one report to print or save as PDF.

**Filters.** The run, condition and time filters are above the results; **More filters**
adds cell line, confluency and genes. A filter with nothing to choose is not shown. Filters
change what you see. They never recalculate results, change the control or pool runs.
Instrument omissions and missing measurements are counted; omitted numeric values
are drawn as crosses and never enter a mean.

On small screens, experiments are shown as cards, and wide charts and tables scroll
sideways within the page.

## 8. Statistics

Choose a run and gene in the **Statistics** tab to see replicate summaries and
normality diagnostics. **Why these statistics, and what do they mean?** explains the reasoning, the test
assumptions and how to interpret the results.

**Which test?** The workbench asks one question, because the plate cannot answer it: *What does
replicate 1 of one condition share with replicate 1 of another?*

| Your answer | Test | What it compares |
| --- | --- | --- |
| **Nothing specific: all cultures come from one batch** (suggested) | Welch's t-test | the ΔCt of the cultures of a condition with those of its control |
| **The same day, passage or donor** | paired t-test | each culture with the control culture of the same replicate |
| **Something else, or no test** | none | fold changes only |

For the paired test, a table lists which culture is paired with which, before anything is calculated.
Partners have the same replicate number, or the same **biological unit** if you filled that in for all
of them. A culture without a partner is left out of the test and named; it stays in the fold change.

**P-values wait for you.** Fold changes, dots and error bars are shown right away. The p-values appear
after you confirm the replicates with **This is correct**, above the results or in **Choose
comparisons**. Until then the figure says what is missing. If the answer leads to another test than
the saved result has, the button above the results also calculates again. Changing the split or
the answer takes the p-values away until you confirm again, and so do plates that you add later.

**How the p-values are calculated**

- Both tests are two-sided and use ΔCt, not fold change, because ΔCt is on a log scale. The unit is the
  culture: its qPCR wells are averaged first and never count as replicates.
- Holm's correction takes into account how many comparisons were made: every gene and condition
  that was tested in the same calculation of one run. A comparison that could not be tested, for example
  because the gene has no Ct in the control, does not count. Results from before version 0.2.0 counted
  those too, and say so; calculate again for the new correction. Separate runs and calculations are not
  corrected together.
- When all cultures come from one experiment, a p-value says how clear the difference is in that
  experiment, not whether it returns when you repeat it. The legend says so.
- With two cultures per condition a test is possible but exploratory, and normality cannot be checked.
- When there is no p-value, the reason is given: for example fewer than two cultures, no variation
  between them, or pairs that are unclear.
- If cultures share a biological unit, Welch's test would count them as separate while they are not. The
  workbench then gives no p-value and points to the paired test.
- Raw Ct figures are not tested, and no success rule for positive controls is applied.

**Distribution & normality** (in QC review and Statistics) shows dot
plots of the ΔCt of each culture and normal probability plots, computed with SciPy's
[`probplot`](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.probplot.html)
with a fitted reference line. The
[Shapiro-Wilk](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.shapiro.html)
test is shown as a diagnostic, not as a rule for choosing a test. Groups with fewer
than three observations or constant values are marked as not assessable. The
diagnostic data can be downloaded as JSON and the plots as SVG. Older analyses
without probability-plot data need a new calculation to show the plot.

**P-values in the figures.** Choose under **P-values**, above the figure, how they are written. The
choice counts for every figure of the experiment and is remembered:

- **Exact values** (default): `p = 0.012`, or only `0.012` in a small figure. When even that does not
  fit, the figure uses stars; what they mean stands below the figure, and in the **Reading guide** of
  **All genes**. Below 0.001 it says `p < 0.001`. Rounding never moves
  a value across 0.05.
- **Stars**: `*` p < 0.05, `**` p < 0.01, `***` p < 0.001 and `ns` for the rest.
- **None**: no marks. The table below the figure stays.

Every value is the Holm-adjusted one. The legend text names the test, what each condition is compared
with and the number of comparisons. Open the line below a figure for all adjusted p-values, n and the
result in words. A mark is only drawn when the result is up to date and all cultures of the condition
are shown, because filters never rerun a test. Two conditions that stand at the same place in a time
course get no mark either; the table says so.

## 9. Figures

**What one dot is** always stands with the figure: above the panels of **All genes** and the
**Figure builder**, and under every single figure. In fold-change figures each dot is one culture,
also on top of bars. In raw Ct figures you choose with **Dots show**:

| Dots show | One dot is | Y-axis |
| --- | --- | --- |
| **Culture means** (default) | one culture: the mean Ct of its qPCR wells | Mean Ct per culture |
| **qPCR wells** | one qPCR well: a Ct as it was measured | Ct per qPCR well |
| **Both** | large: one culture; small and faint: its qPCR wells | Ct |

The line beside it also says how many wells each culture has, such as *the mean Ct of its 4 qPCR
wells*. A much larger number than you pipetted means that the wells are not yet divided into
cultures. Hover a dot to see its sample, Ct and, for a well, its position on the plate.

The choice counts for all Ct figures of the experiment, is remembered, and is named in the legend
text and the exported files. It changes only what you see. The line, the error bars and *n* always
count each culture once, because the qPCR wells of one culture are repeats of the same measurement.
With one well per culture there is nothing to choose. Wells without a sample name, and technical
controls, are always shown per well.

**Other marks.** A horizontal line (or the bar) shows the mean of the condition. A red cross is a
well that was left out. Among conditions without time points, controls are grey.

**Dots or Bars** above the figure sets how the mean is drawn, in every fold-change figure of the
experiment. The choice is remembered. On the log₂ axis bars start at 1×, because 1× means no change; on a
linear axis they start at 0. For the classic bar chart, choose **Bars** and set
**View options → Expression axis** to **Linear fold change**.

**Error bars** go up and down from the mean, on dots and on bars. Choose what they show above the
figure; the choice counts for every figure of the experiment:

| Error bars | What they say | How |
| --- | --- | --- |
| **SD** (default) | how much the cultures differ from each other | sample SD of the cultures |
| **SEM** | how precisely their mean is known | SD ÷ √n, so it shrinks with more cultures |
| **None** | only the dots and the mean | |

The figure, its exported files, its legend text and the numbers beside it name the one you chose. The
Excel file always gives the SD. **How was
this calculated?** shows how the SEM follows from the SD.

Error bars are drawn from 3 cultures per condition, because the spread of two says little. With
two cultures, **Show them for 2** (under the figure, or above **All genes**) draws them too. A single plot can differ:
**Settings → Style & colors**, then **Save this plot**.

**Under each condition** the axis states n, the number of cultures, and the name.

- Words that all names start with are written once, below the axis.
- A treatment stands beside its control, with a line under both that names what they share,
  such as the dose. *25nm* and *25 nM* are read as the same dose. When there is no room for
  every name, two colours in a legend name the control and the treatment.
- When conditions have different controls and share no such name, each one says what it is
  compared with (for example *vs 75 nM scrmbl*). With several runs the controls are named in the
  order of the runs. The y-axis then reads "Fold change vs own control".
- Names are never cut off: long ones are turned, and with many conditions the chart scrolls sideways.

**Expression axis.** The default is a log₂ fold-change axis, so 0.5× and 2× are the
same distance from 1×. On this axis the line (or bar) and whiskers show the geometric mean
×/÷ geometric SD, which is the mean ± SD of log₂ fold change (−ΔΔCt), or the same with the SEM.
Such error bars look equally long up and down on this axis, but not in fold changes: 4× ×/÷ 2 runs
from 2× to 8×. A linear axis shows the arithmetic mean ± SD or SEM. The heatmap,
Gene explorer and Key changes use the same geometric mean, so a control
reads exactly 1×. The Statistics cards show the arithmetic mean saved with each
analysis and state that they do. Ticks read as fold changes (0.25×, 0.5×, 1×, 2×);
on a short axis also 0.75×, 1.5× and 3×.
The range always includes 1× and at least two powers of two. A linear axis can be
chosen per plot (**Settings → Y scale**) or for the whole dashboard
(**View options → Expression axis**).

**Time axis.** Time is drawn to scale by default. Equal spacing is used when the
closest time points would overlap, for bar charts, or when you choose
**Measured times**; **Proportional elapsed time** always draws to scale. Labels keep
the actual day or hour values, and figures state when equal spacing is used. The
y-axis title names the control, for example "Fold change vs Day 0 (log₂ scale)".

**Legends and colors.** Time courses with up to four series and a constant n are
labelled at the line ends, with n stated once. Otherwise a legend is placed above the
plot. Colors stay consistent across panels and filters. Ct axes are scaled per gene.

**Settings → Axes.** Set X and Y limits, tick intervals, axis titles and time spacing.
Changes are previewed immediately.

- **Save this plot** stores only the settings that differ from the defaults of the experiment.
- **Apply axes to all expression plots** (or **all Ct plots**) makes them the default
  and clears individual axis settings for that quantity. Individual styles are kept.
- **Use dashboard settings** removes a plot's own settings. **Reset to automatic**
  clears manual axes.
- **Cancel preview** or Escape discards the preview. **View options → Undo appearance
  change** restores the previous appearance.

Invalid limits and very dense tick intervals cannot be saved. When manual limits crop
the data, the figure states how many measurements and intervals, and whether the 1× line, lie
outside the axes. Cropping never excludes or recalculates data.

**Settings → Style & colors.** Color by condition and run, condition, confluency,
cell line, run or sample, or choose a **Color palette**. Bar fills, points
and bar outlines have separate color controls, and individual bars and points can be
overridden. Point size, filled or hollow points, bar opacity, line width and grid
lines are adjustable. **Apply style to entire dashboard** sets the style as the
default for both quantities and keeps axis settings. Colors never change what
counts as a culture.

**View options → Axes & colors** sets shared or individual Y scales for
expression and for Ct. Shared ranges include the selected genes, the cultures
and their error bars; Ct ranges also include technical controls. Pinning and
search do not change shared ranges. Numeric X limits use proportional time and save
their time unit. A plot with an incompatible time unit falls back to an automatic X
axis and says so.

**Figure style** (under **View options → Figure & export**) sets the look and the sizes, on screen
and in every export:

| Style | Look | Single / double column | Smallest text |
| --- | --- | --- | --- |
| Screen | light grid lines | 85 / 180 mm | 8 pt |
| Journal | Arial, no grid lines | 85 / 180 mm | 8 pt |
| Nature | as Journal | 89 / 183 mm | 7 pt |
| Science | as Journal | 57 / 121 mm | 7 pt |
| Cell Press | as Journal | 85 / 174 mm | 7 pt |

Journals change their requirements, so check the author guide before you submit.

Appearance settings are stored per experiment in your browser. They do not create
analysis versions or change results. The interface uses the bundled Inter typeface,
so it does not depend on fonts installed on the computer.

## 10. Exports

### All results in one Excel file

**Download Excel**, at the top of an experiment, saves every gene and run in one file with three
sheets:

- **Summary**: one row per gene and condition, with its control, the number of cultures, fold change,
  log2 fold change, the spread between cultures, the test and its p-values, or why there are none.
- **Replicates**: one row per gene and culture, with the wells, the Ct of every qPCR well and each step
  to the fold change.
- **Settings**: reference genes, controls, what was left out and why, the test, genes and runs without
  a result, and what each column means.

Every step from Ct to fold change is a formula. Click a cell to see which cells it uses. If you change
or remove a Ct in the file, every fold change that depends on it follows, also when the Ct belongs to a
control. Rows that then differ from the app turn yellow, and **Settings** counts them. P-values are
fixed values from the app: to update those, leave the well out in the app and recalculate.

To leave out a whole culture in the file, clear its cells from **ΔCt** to **log2 fold change**. If you
remove all its Cts instead, its formulas and those that use it as a control show `#DIV/0!`.

Colours show where a number comes from: blue is a Ct from your file, black is a formula, grey is a fixed
value from the app. An empty fold change always has its reason under **Note**, which also says when
results are out of date or the number of cultures has not been confirmed.

Do not sort the **Replicates** sheet, because **Control ΔCt** points to the rows of the control cultures.
Filtering is safe, and so is sorting **Summary**.

The fold change in **Summary** is the geometric mean of the cultures, as in charts with a log₂ axis. A
chart with a linear axis shows the ordinary mean, which is higher when cultures vary.

To export an earlier calculation, choose **Excel** in its row in **History**. The file says so when the
app has a newer result for one of its genes.

### Figures

Each figure has an **Export** menu with:

- **Vector SVG**, which stays sharp at any size and can be edited;
- **PNG · 600 dpi**, sized for the selected publication width and including
  physical-resolution metadata;
- **Copy legend text**: a text to paste under the figure and edit, with what the dots, line
  and error bars are, the control, the reference genes and n. The same text is under **Notes**;
- the plotted data as CSV, with a `visible_under_axis_limits` column. For raw Ct it has one row per
  qPCR well, with the mean of its culture in `culture_mean_ct`; and
- the methods and provenance as JSON.

Choose the width under **View options → Publication width**; the sizes depend on the **Figure
style** (section 9). Dashboard panels export at single-column width. The file holds the figure
alone: axes, dots, n, conditions and their controls. It always says when results are out of
date or when axis limits leave out data. Points that still need review stand in the legend text,
under **Check before use**. Tick **Notes under exported figures** to print all notes below the
figure as well. Empty figures cannot be exported.

**Export PDF** (All genes), **Print current view / Save PDF** (View options) and
**Print selected report / Save PDF** (Figure builder) open the browser print dialog to save a
vector PDF. The page starts with the experiment's name, and printed panels keep their
physical size.

### CSV and JSON

**History** also has the latest result of one gene as CSV, and the results and settings of each saved
gene as JSON.

## 11. Versions and recalculation

Every calculation is saved as a new version with its settings and input hashes.
**History** lists one row per calculation; calculating all genes at once counts as one
row. Expand a row to open a gene's saved result or download its results and settings
as JSON, or download the whole calculation with **Excel**. Results saved by earlier releases are kept when the database is opened.

Saved changes to the samples, the significance test, the notes about the experiment or the well
exclusions increase the analysis revision. Existing results are then marked as out of date, and
**Recalculate results** creates new versions with the saved reference genes and
controls and the current setup. Unsaved setup edits are never applied or discarded
silently. The overview shows one consistent set of settings per run; earlier
settings remain available in History.

Updating the workbench does not recalculate saved analyses.
