# Checklist: rm3100_magnetic_field_survey

## Section: _meta

### Procedure: Survey scope
- Action: Confirm demo scope
- Spec: Generic magnetic field demo
- Result:
- Status:
- Comment:

#### Instructions
Use this checklist to collect and report general three-axis magnetic field observations from an RM3100 sensor. It demonstrates human readiness gates, script-owned timed acquisition, traceable calculations, plots, and machine-readable evidence. It is not a calibrated site-acceptance, personnel-safety, navigation, or product-diagnostic procedure. Apply domain-specific limits only in a separately reviewed derivative.

#### Relationships
- AJ86RYWWXF9QF7X7

## Section: Setup

### Procedure: Sensor connection
- Action: Connect RM3100 sensor
- Spec: Serial link ready
- Result:
- Status:
- Comment:

#### Instructions
Connect an RM3100 acquisition device and identify its serial port. Use firmware or a viewer that exports the CSV fields documented in `README.md`. Record the actual port or replay-file source; do not assume that COM5 or any other port is portable between systems.

#### Relationships
- K9Y3QX6WEDEDMJ7D

---

### Procedure: Collection runner
- Action: Start collection watcher
- Spec: Runner watching
- Result:
- Status:
- Comment:

#### Instructions
In Checklist Assistant, select the `RM3100 timed collection watcher` checklist-local script and press Start. The watcher polls this instance for readiness gates. For live acquisition, the server process must provide `RM3100_VIEWER_PATH` and `RM3100_PORT`; optional replay mode is documented in `README.md`. Start the watcher before marking a preparation row Pass. Stop writes an instance-local request that is observed between collections; a collection already underway finishes and must still satisfy every validation check.

#### Relationships
- DG2NCXK33G9RZJ4M

## Section: Acquisition

### Procedure: Prep stationary baseline
- Action: Stabilize sensor
- Spec: Ready for 15 s baseline
- Result:
- Status:
- Comment:

#### Instructions
This is collection type 1. Place the sensor on a stable nonmagnetic support, secure the cable so it cannot tug the board, and keep nearby objects stationary. The method runs for about 18 seconds total: 3 seconds of zeroing followed by 15 retained seconds using the baseline profile (viewer mode 2, cycle count 200). Start the collection watcher first. Press Pass only when the physical setup is ready. That Pass relationship queues `Stationary baseline capture`; the script records exact requested, process-start, retained-phase, and completion times.

#### Relationships
- 9W6JE9V3RK903HZ2
- passPropagateValidatedOther MVEZZ4MEDZ7XTJTY

---

### Procedure: Stationary baseline capture
- Action: Run 15 s baseline
- Spec: Script completes capture
- Result:
- Status:
- Comment:

#### Instructions
This row is script-owned. The preparation relationship sets it to Other, meaning queued. The watcher starts the viewer, records a 3-second zeroing interval, then changes Result to an ACTIVE cue for the 15-second retained interval. Do not move the sensor, cable, or nearby objects until this row becomes Pass. Pass means the CSV was valid, timing and sample checks completed, and evidence was attached; it does not grade the measured field against an external limit.

#### Relationships
- MVEZZ4MEDZ7XTJTY

---

### Procedure: Prep timed field change
- Action: Arrange field change
- Spec: Ready for timed sequence
- Result:
- Status:
- Comment:

#### Instructions
This is collection type 2. Keep the sensor fixed. Choose one ordinary object that produces a visible magnetic response and define repeatable start and near positions without prescribing a universal distance. The method runs for about 23 seconds total: hold the object at the start position for 3 seconds of zeroing, approach the near position during retained seconds 0-5, hold during seconds 5-15, and return during seconds 15-20. It uses the survey profile (viewer mode 6, cycle count 125). Start the watcher first, then press Pass when both sensor and object are at their initial positions. Follow the phase cues written into `Timed field change capture`.

#### Relationships
- W2S1P1GKBTSZVVSA
- passPropagateValidatedOther JWJC27X7FAEG712F

---

### Procedure: Timed field change capture
- Action: Run 20 s field change
- Spec: Script completes capture
- Result:
- Status:
- Comment:

#### Instructions
This row is script-owned. Other means queued or active. The watcher writes ZEROING, APPROACH, HOLD, and RETURN cues with UTC timestamps while the external viewer runs. The operator should watch this row or the runner console because the prototype has no dedicated hardware ready lamp. The row becomes Pass only after the retained CSV, timing record, calculations, and evidence files are complete.

#### Relationships
- JWJC27X7FAEG712F

---

### Procedure: Prep spectral occupancy
- Action: Stabilize for spectrum
- Spec: Ready for 30 s spectrum
- Result:
- Status:
- Comment:

#### Instructions
This is collection type 3. Fix the sensor and cable in place and define the ordinary operating condition to observe. The method runs for about 33 seconds total: 3 seconds of zeroing followed by 30 retained seconds using the FFT profile (viewer mode 8, cycle count 100). The longer retained interval supplies overlapping one-second FFT windows for percentile-band evidence. Start the watcher first and press Pass only when the condition can remain unchanged for the full interval.

#### Relationships
- 0EAR2KM0KQHDR3P6
- passPropagateValidatedOther 2DFWT1H6MXA1954T

---

### Procedure: Spectral occupancy capture
- Action: Run 30 s spectrum
- Spec: Script completes capture
- Result:
- Status:
- Comment:

#### Instructions
This row is script-owned. Other means queued or active. After zeroing, the watcher writes an ACTIVE cue and collects the full 30-second retained interval. Keep the setup unchanged until the row becomes Pass. The resulting distribution chart shows window-to-window FFT amplitude percentile bands and a maximum cap; those bands describe occupancy within this run rather than an application limit.

#### Relationships
- 2DFWT1H6MXA1954T

## Section: Analysis

### Procedure: Collection register
- Action: Update session index
- Spec: Session index updated
- Result:
- Status:
- Comment:

#### Instructions
The watcher updates this row after every collection attempt. `images/summary.json` is the session index: it lists each selected method, validation outcome, exact timing, settings, per-collection summary path, source CSV, plots, and checklist row updates. Failed method attempts remain traceable instead of disappearing. Unselected collection types remain blank or may be marked NA by the operator.

#### Relationships
- Z4TKDV1NN7XNPTSY

---

### Procedure: Latest mean field vector
- Action: Summarize latest vector
- Spec: Measurement recorded
- Result:
- Status:
- Comment:

#### Instructions
Report the arithmetic mean X, Y, and Z components for the most recently completed collection. Orientation, offsets, nearby magnetic material, and calibration state affect these values. Use the session index to retrieve the same metric for earlier collections.

#### Relationships
- XVV3GFYHAHNNN16R

---

### Procedure: Latest field magnitude
- Action: Calculate latest magnitude
- Spec: Measurement recorded
- Result:
- Status:
- Comment:

#### Instructions
Report the mean vector magnitude for the most recently completed collection. Completion means that a finite value was calculated; it does not establish that the environment passes an external limit.

#### Relationships
- 68AGW51FRAXN2A4N

---

### Procedure: Latest field variation
- Action: Calculate latest variation
- Spec: Measurement recorded
- Result:
- Status:
- Comment:

#### Instructions
Remove each axis mean, then report the root-mean-square vector deviation and peak-to-peak magnitude span for the latest collection. This describes change within the recorded window without assigning an application-specific threshold.

#### Relationships
- FVK0AHQWCS8S1QPP

---

### Procedure: Latest AC component
- Action: Calculate latest peak
- Spec: Measurement recorded
- Result:
- Status:
- Comment:

#### Instructions
Apply a Hann window to the de-meaned axis signals and report the strongest component above 1 Hz in the latest collection. Treat short captures and low-amplitude peaks as observations, not source identification.

#### Relationships
- 2XAPP07B3T5RF5RV

## Section: Evidence

### Procedure: Time-series evidence
- Action: Render collection histories
- Spec: PNG files declared
- Result:
- Status:
- Comment:

#### Instructions
Render one three-axis time series per completed collection. Generated PNGs belong under `reports/<instance_id>/images/` and are copied into the next self-contained Checklist Assistant report.

#### Relationships
- QD6D3FYMEDM488B9

---

### Procedure: Spectrum evidence
- Action: Render collection spectra
- Spec: PNG files declared
- Result:
- Status:
- Comment:

#### Instructions
Render one single-sided amplitude spectrum per completed collection. Each caption states its transform length and effective sample rate.

#### Relationships
- FEFMVAN5BNF3PMQH

---

### Procedure: Distribution evidence
- Action: Render percentile bands
- Spec: PNG files declared
- Result:
- Status:
- Comment:

#### Instructions
Split the latest collection into overlapping, Hann-windowed FFT slices. For its dominant axis, render nested percentile bands from p0 through p100, guide lines at p50, p90, and p99, and a maximum cap. This visualization shows how often amplitudes occupied each frequency band during the collection.

#### Relationships
- 0E29RXZZE338DK0Z

---

### Procedure: Machine data package
- Action: Attach session evidence
- Spec: Files attached
- Result:
- Status:
- Comment:

#### Instructions
Attach every retained capture CSV and per-collection summary, plus the session `summary.json`, through the `chax-report-images-v1` manifest. The session index is sufficiently detailed to reconstruct which method ran, its timing, its calculations, its plots, and the Checklist Assistant procedures it updated.

#### Relationships
- G9V4HJ7BNHJJ90MP
