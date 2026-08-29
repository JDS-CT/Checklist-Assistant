# RM3100 Magnetic Field Survey

This public example turns generic RM3100 three-axis captures into a hybrid human/script Checklist Assistant session. A human prepares the physical condition and marks a readiness gate Pass. A checklist relationship immediately marks the paired collection row Other (queued), and a running watcher owns that row until timed acquisition, analysis, and evidence generation finish.

The example makes no facility-specific, safety, product-acceptance, or domain-specific claims. A regulated or specialized derivative should add reviewed hardware setup, calibration controls, traceability fields, and application-specific limits.

## Collection methods

| Type | Preparation gate | Viewer profile | Timing after Pass | Operator method |
| --- | --- | --- | --- | --- |
| 1: Stationary baseline | `Prep stationary baseline` | Mode 2, cycle count 200 | 3 s zeroing + 15 s retained | Keep sensor, cable, and nearby objects fixed. |
| 2: Timed field change | `Prep timed field change` | Mode 6, cycle count 125 | 3 s zeroing + 5 s approach + 10 s hold + 5 s return | Hold at the defined start position during zeroing, then follow APPROACH, HOLD, and RETURN cues. |
| 3: Spectral occupancy | `Prep spectral occupancy` | Mode 8, cycle count 100 | 3 s zeroing + 30 s retained | Keep the defined condition unchanged for overlapping FFT windows. |

The Pass event is the request time, not proof that data exists. Its `passPropagateValidatedOther` relationship changes only the paired script-owned row to Other. The watcher writes UTC-stamped ZEROING and active-phase cues, validates the returned CSV, creates evidence, and only then changes the collection row to Pass. If no watcher is running, Other remains a visible queued state.

The prototype has no dedicated hardware ready lamp. Watch the paired collection row or runner output after pressing Pass. The watcher polls every 250 ms by default, but viewer startup and operating-system scheduling are recorded separately in the collection summary instead of being assumed instantaneous.

In this first-pass connector, the phase clock begins immediately after the viewer process is launched. Because the viewer contract has no explicit ready handshake, retained acquisition is recorded as *expected* to begin `zero_seconds` later. A production connector should replace that launch-time boundary with an explicit device-ready or first-sample event.

## Input contract

The analysis bridge requires a UTF-8 CSV with these columns:

- `elapsed_s`
- `x_uT`
- `y_uT`
- `z_uT`
- `mag_uT`

The commonly exported `x_uT_zero`, `y_uT_zero`, `z_uT_zero`, and `mag_uT_zero` columns are accepted but are not required. Extra columns, including raw counts and milligauss values, are retained in the attached CSV.

The PNI RM3100 Sensor Suite User Manual is the authoritative source for register behavior and the way cycle count affects gain, sensitivity, noise, and sampling rate:

<https://pnicorp.com/wp-content/uploads/RM3100-Sensor-Suite-User-Manual-R07-1.pdf>

## Live checklist workflow

Before starting Checklist Assistant, provide the external viewer and port to the server process:

```powershell
$env:RM3100_VIEWER_PATH = "C:\path\to\rm3100_viewer.exe"
$env:RM3100_PORT = "COM5"
```

The viewer may also be a PowerShell `.ps1` wrapper. It must accept `--port`, `--duration`, `--zero-seconds`, `--csv`, `--mode`, and `--no-plots` arguments.

Then:

1. Import `examples/rm3100_magnetic_field_survey` into a fresh instance.
2. Open checklist-local scripts, select `RM3100 timed collection watcher`, and press Start.
3. Confirm that `Collection runner` becomes Pass with `WATCHING 3 READINESS GATES`.
4. Complete the physical preparation for one collection type and mark only that preparation row Pass.
5. Follow cues in the paired collection row until it becomes Pass or Fail.
6. Repeat for any other desired types; leave unselected rows blank or mark them NA.
7. Press Stop on the watcher, then generate the HTML report.

Stop writes an ignored, instance-local stop request that the watcher observes between collections. An active viewer capture is allowed to finish and must still satisfy every validation check; the stop request never marks it Pass.

## Replay and one-file analysis

Replay exercises relationship and report plumbing without claiming a new physical acquisition:

```powershell
python scripts/rm3100_timed_runner.py `
  --watch `
  --replay-csv C:\path\to\capture.csv `
  --instance-id <INSTANCE_ID>
```

For a single existing CSV without the readiness watcher:

```powershell
python scripts/rm3100_chax_bridge.py `
  --csv C:\path\to\capture.csv `
  --instance-id <INSTANCE_ID> `
  --collection-type stationary_baseline `
  --profile "documented acquisition settings" `
  --observation "documented generic condition"
```

Use `--offline` to create one-file evidence without API updates.

## Spectral distribution method

Every indexed collection attempt receives three PNGs: time series, axis spectra, and a spectral-occupancy chart. The last chart selects the axis with the strongest component above 1 Hz, divides its de-meaned signal into overlapping approximately one-second Hann windows, calculates a single-sided FFT amplitude for each window, and renders:

- nested p0-p10 through p99-p100 amplitude bands;
- p50, p90, and p99 guide curves;
- a blue p100 maximum cap.

Dark lower bands show commonly occupied amplitudes; lighter upper bands and the blue cap show progressively rarer extremes. These are empirical percentages of windows in the recorded run, not confidence intervals or pass/fail bands.

## Report evidence package

Runtime output is ignored by git and organized by instance and collection:

```text
reports/<instance_id>/images/
  manifest.json
  summary.json
  collections/
    <method>-<timestamp>/
      capture.csv
      summary.json
      rm3100_time_series.png
      rm3100_spectrum.png
      rm3100_spectral_distribution.png
```

`summary.json` at the image root is a `chax-rm3100-survey-session-v1` session index. It preserves method selection, exact timing, phase cues, settings, per-collection calculations, source paths, evidence paths, and checklist mappings. The generated HTML renders all declared PNGs inline and links to `images/summary.json`, `images/manifest.json`, and retained collection files copied into the report directory.

## Development self-test

The self-test synthesizes data in a temporary directory. It never requires a sensor and never writes sample data into the repository:

```powershell
python scripts/test_rm3100_chax_bridge.py
```
