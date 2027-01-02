# qPCR Analysis Workbench

The qPCR Analysis Workbench turns raw Ct/Cq exports from qPCR instruments into
normalized, quality-checked results and publication figures. It runs on your own
computer and opens in your web browser. Your files and results are not uploaded
anywhere.

**[Installation](#installation)** · [Using the workbench](#using-the-workbench) ·
[Calculation conventions](#calculation-conventions) · [Development](#development) ·
[User guide](docs/user-guide.md)

## Features

- Imports CSV and Excel (XLSX/XLSM and legacy XLS) result exports, including
  QuantStudio workbooks that contain several instrument runs and raw Ct tables
  pasted into analyzed lab workbooks. Existing calculations are identified in
  import notes; the workbench imports raw measurements and calculates its own analysis.
  Files containing only lab plans need a corresponding qPCR results file.
- Analyzes an experiment spread over several plates as one run with a shared
  control, or keeps the plates as separate runs. Plates can be added later.
- Shows raw Ct values as a plate map, table and heatmap immediately after import.
- Reads the plate layout from the Ct values when an export has no sample names:
  replicate wells are found and the samples numbered, the same number for the same
  sample in every gene. It asks when the pattern is unclear, or when one placeholder
  name covers a whole plate. Real names can be pasted over the numbers in one go, filled
  from a list in pipetting order, pasted from an Excel plate grid, or drawn on the plate.
- Reads replicates from the plate when all wells of a condition share one name: separate
  cultures, each measured in a few qPCR wells. It says so, and one click confirms or changes it.
- Normalizes target genes to one or more reference genes, separately for each run, and
  compares every condition with its own control: the same dose of scrambled siRNA for a
  dose series, or `CMV - DOX` for `CMV + DOX`. Every choice can be changed; comparing
  different doses gives a warning.
- Shows every culture as a dot, with n and the control on the axis. Raw Ct figures can show the
  single qPCR wells instead, or both, and always say what one dot is. Click a dot to see how
  its fold change was calculated, from the Ct of each qPCR well onwards.
- Recognizes reference-gene stability experiments ("housekeeping genes", "hkg") and,
  once you confirm, ranks the candidate genes by geNorm M and pairwise variation and
  plots their raw Ct per condition, without fold changes.
- Flags signal in no-template controls and wide spread between the qPCR wells of a culture,
  and records every exclusion and review note in an audit trail.
- Tests every condition against its control: Welch's t-test, or a paired t-test when replicates
  share a day, passage or donor, with Holm correction. P-values appear once you confirm the
  replicates, as exact values or stars; when there is none, the figure says why.
- Exports every gene to one Excel file: a summary per condition, one row per culture with live
  formulas from Ct to fold change, and the settings used.
- Exports figures as vector SVG, 600 dpi PNG and PDF, together with the plotted data
  (CSV) and the methods and settings used (JSON).
- Saves every calculation as a new version, so earlier results remain available.

## Installation

The workbench is installed as a Python package with [uv](https://docs.astral.sh/uv/).
You do not need to install Python, Node.js or Git, and you do not need administrator
rights.

**Requirements**

- Windows, macOS or Linux
- An internet connection during installation

The repository and release downloads are public. No GitHub account is needed.

**Quick install on Windows**

Run each command in **PowerShell**.

1. Install uv, then close and reopen PowerShell. Skip this step if uv is already
   installed, for example for saRNA Designer.
   ```powershell
   powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
   ```
2. Download `qpcr_workbench-0.2.4-py3-none-any.whl` from the
   [latest release](https://github.com/JoepVondervoort/qpcr-dashboard/releases/latest)
   to your Downloads folder.
3. Install the workbench, then close and reopen PowerShell:
   ```powershell
   uv tool install --python 3.11 "$env:USERPROFILE\Downloads\qpcr_workbench-0.2.4-py3-none-any.whl"
   ```
4. Start it:
   ```powershell
   qpcr-workbench
   ```
   The workbench opens in your browser at <http://127.0.0.1:8002/>. Keep the
   PowerShell window open while you work, and press **Ctrl+C** in it to stop.

For macOS, troubleshooting and a more detailed walkthrough, see
**[INSTALL.md](INSTALL.md)**.

**Updating.** Download the new `.whl` file from the releases page and run the
install command from step 3 with the new file name. `uv tool upgrade` does not
update installations made from a file. Your data is kept.

**Where your data is stored.** All projects, settings, saved analyses and copies
of imported files are kept in `.qpcr-workbench` in your home folder
(`C:\Users\<name>\.qpcr-workbench` on Windows). Updating or uninstalling the
workbench does not change this folder. To make a backup, stop the workbench and
copy the folder. The workbench only accepts connections from your own computer.

## Using the workbench

1. **Import.** Choose **+ Upload results** or drop export files anywhere in the window.
   With several files, say whether they are separate experiments or plates of one
   experiment. The plate with its raw Ct values opens straight away. Each instrument run is kept
   separate unless you combine plates into one run.
2. **Name the samples on the plate** if the export does not. The workbench numbers
   them when the plate pattern is clear, or offers its guess when it is not.
   **Give the samples their names** opens **Plate layout**, where the real names are
   pasted over the numbers.
3. **Describe the samples.** Open **Set up analysis** and check the suggested
   treatments, concentrations and cultures under **Check samples**. Each culture is shown
   with its qPCR wells, in a table and on the plate, where you can also exclude wells. Expand
   individual samples for optional fields, then choose **Save and go to step 2**.
4. **Choose comparisons.** Confirm the reference genes and comparison controls.
   The table shows what each condition is compared with: 50 nM treatments use 50 nM
   controls unless you choose otherwise. Choose **Save and go to step 3**, review the summary, then **Calculate expression**. A reference-gene
   stability experiment skips this step: its results appear on the Overview as
   soon as the samples are named.
5. **Answer what needs a check.** One line above the results lists what the workbench
   assumed or found: how replicates were read and what they share (the p-values wait for
   this), control signals, and cultures whose qPCR
   wells differ by more than 1 cycle (adjustable). Exclude wells with a reason, or mark a
   finding as reviewed with a note.
6. **Inspect and export.** The **Overview** starts with the chart of one gene and its
   numbers, then shows all genes in one heatmap. **All genes**, **Statistics** and
   **History** show the rest. **Download Excel** saves all results in one file, and every
   figure has an **Export** menu.

The **Experiments** page lists all imports, and the **Gene explorer** shows one gene
across experiments and runs. The [user guide](docs/user-guide.md) describes every
view and setting.

## Calculation conventions

The main analysis choices are listed here so that results can be interpreted and
reported correctly. The [user guide](docs/user-guide.md) gives the full details.

- The qPCR wells of a culture are averaged (technical replicates). They do not increase
  n, which is the number of cultures (biological replicates).
- With several reference genes, the reference value is the arithmetic mean of their
  Ct means. Under the usual equal-efficiency assumption, this equals the geometric
  mean of their quantities. Every selected reference gene must be present for a
  sample to receive a normalized result.
- 1× is the mean ΔCt of the control cultures chosen for a condition. A target
  that is not detected in every control sample is normalized to the first later
  time point where it is, and the figure says so.
- Instrument runs are never pooled unless you combine their plates into one run,
  and a sample's wells are never pooled across plates. Cultures are
  not combined automatically.
- No-template controls (for example H2O, water and NTC) are recognized and excluded
  from normalization and statistics. They remain visible in the raw data.
- Expression figures use a log₂ fold-change axis by default and show the geometric
  mean ×/÷ geometric SD. A linear axis is available.
- P-values come from a two-sided test on the ΔCt of the cultures, Holm-corrected for all
  comparisons tested in one calculation. They are shown after you confirm what one replicate is
  and what replicates share across conditions; that answer chooses Welch's test, the paired
  test or no test. Other designs (repeated measures, blocks, factorial) get fold changes only.
- The screening threshold (default 1.5×) marks large effects. Crossing it is not
  evidence of statistical significance.
- Saved analyses keep the settings and inputs they were calculated with. Changing
  the sample setup or updating the workbench never recalculates them silently.

## Scope and limitations

- Input must be Ct/Cq result exports. Ct values are not called from amplification
  curves.
- The importer has been verified on QuantStudio 5 exports (XLSX and XLS), including
  plates whose sample names are empty or a single placeholder. Other workbook
  layouts may not import yet; they produce an error message instead of an empty
  experiment.
- Assay efficiencies are not estimated or applied. Stability rankings assume 100%
  efficiency.
- This is a single-user application for one computer. It has no user accounts,
  sharing or central hosting.

## Development

**Requirements:** Python 3.11 or later and Node.js 20.19 or later.

**Set up**

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
npm --prefix frontend ci
```

**Run in development mode** (two terminals)

```bash
python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000 --reload
```

```bash
cd frontend
npm run dev -- --host 127.0.0.1 --port 4173
```

Open <http://localhost:4173>. Vite forwards `/api` and `/openapi.json` to the API on
port 8000, so the browser only talks to one address. Use `--host 0.0.0.0` only if you
need to open the development server from another device, because it makes the
server reachable from your network.

To run the packaged single-address mode from a checkout, build the interface with
`npm --prefix frontend run build` and start `python -m backend`. This is the same
launcher as the installed `qpcr-workbench` command.

A `qpcr-workbench` command installed from the checkout with
`uv tool install --python 3.11 --editable .` runs the checkout's current code and its
last `frontend/dist` build, but keeps the packages of its install. After a dependency
is added to `pyproject.toml`, the launcher names the missing package and the command
that updates it: `uv tool install --python 3.11 --editable . --reinstall`. Under WSL
the launcher opens the Windows browser (`wslview` or `explorer.exe`) unless `BROWSER`
is set.

**Checks**

```bash
python -m pytest
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

End-to-end browser tests use synthetic data, temporary storage and free ports:

```bash
python -m pip install playwright
python -m playwright install chromium
python scripts/check_import_browser.py
python scripts/check_concentrations_browser.py
python scripts/check_replicates_browser.py
python scripts/check_excluded_wells_browser.py
```

Options: `--packaged` runs the same checks through the `qpcr-workbench` launcher
(this rebuilds `frontend/dist`), and `--workbook <file.xlsx>` adds checks against a
local LAD081 workbook. Set `QPCR_TEST_CHROMIUM` to use an existing Chromium
executable.

**Configuration**

| Variable | Purpose |
|---|---|
| `QPCR_DATA_DIR`, `QPCR_UPLOAD_DIR` | Database and upload folders. Default: `backend/data` and `backend/uploads` in a checkout. The `qpcr-workbench` launcher sets them from `--data-dir`. |
| `QPCR_CORS_ORIGINS` | Comma-separated origins allowed to call the API from another address. Empty by default, so other websites cannot read local data. |
| `QPCR_BACKEND_URL` | API address that the Vite development server forwards to. Default: `http://127.0.0.1:8000`. |
| `VITE_API_ROOT` | Build-time API address for deployments that serve the API separately. Requires a matching `QPCR_CORS_ORIGINS`. |

To open the data of a development checkout with the installed app, run
`qpcr-workbench --data-dir ~/qpcr-dashboard/backend`.

**Project layout**

| Path | Contents |
|---|---|
| `backend/qpcr_engine/` | File parsing, normalization, quality checks, statistics and the Excel export |
| `backend/app.py` | HTTP API and SQLite storage |
| `backend/__main__.py` | The `qpcr-workbench` launcher |
| `frontend/` | React and TypeScript interface (Vite) |
| `scripts/` | End-to-end browser tests |
| `docs/` | User guide and development roadmap |

**Research data.** Research workbooks, PDFs, local databases, uploads and backups
are excluded by `.gitignore`. Tests that need the private LAD081 workbook are skipped
when it is absent. Do not force-add research files: removing a file later does not
remove it from the Git history.

## Releasing

1. Increase `__version__` in [backend/__init__.py](backend/__init__.py), which is
   the single source of the version number. Update the wheel file name in this
   README and in [INSTALL.md](INSTALL.md) to match. A test checks that they agree.
2. Commit, tag and push:
   ```bash
   git tag v0.2.4
   git push origin main v0.2.4
   ```
3. The [checks workflow](.github/workflows/checks.yml) runs the tests, builds the
   wheel, installs and starts it on Windows and Linux, and publishes it as a GitHub
   release for the tag unless one has already been published manually.

Without GitHub Actions, build the wheel locally with `uv build --wheel` (requires
Node.js; output in `dist/`) and publish it with
`gh release create v0.2.4 dist/qpcr_workbench-0.2.4-py3-none-any.whl`.

Before a public release, rename the Python package from the generic `backend` to a
distinctive import name, choose a license, and check the Git history for research
data.

## Roadmap

Planned work includes database migrations with automatic backups, cross-experiment
comparisons and optional hosted accounts. See
[docs/upgrade-plan.md](docs/upgrade-plan.md).
