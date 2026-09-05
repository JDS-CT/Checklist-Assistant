# Checklist: rm3100_magnetic_field_survey

## Section: _meta

### Procedure: Survey scope
- Action: Confirm demo scope
- Spec: Generic magnetic field demo
- Result:
- Status:
- Comment:

#### Instructions
Use this checklist to collect and report general three-axis magnetic field observations from an RM3100-compatible sensor. It demonstrates human readiness gates, browser-owned timed acquisition, traceable calculations, plots, and machine-readable evidence. It is not a calibrated site-acceptance, personnel-safety, navigation, or product-diagnostic procedure. Apply domain-specific limits only in a separately reviewed derivative.

#### Relationships
- KQ4W6S1ZAQD06S40

## Section: Setup

### Procedure: Collector session
- Action: Bind browser collector
- Spec: Checklist instance loaded
- Result:
- Status:
- Comment:

#### Instructions
Open the checklist-local `browser/index.html` collector through the same Checklist Assistant server and enter this run's 16-character instance ID. The browser owns this row. Pass means the collector retrieved this exact checklist revision and can address its rows; it does not mean a sensor is connected or a collection has started.

#### Relationships
- CH9PB7B0QDY4W2FD

---

### Procedure: Acquisition source
- Action: Select live or replay source
- Spec: Browser source selected
- Result:
- Status:
- Comment:

#### Instructions
The browser owns this row. For live collection, press `Connect live sensor` and select the Arduino in the browser permission prompt; no portable workflow should assume a COM or tty name. For replay, choose a local CSV. Pass records which path was selected while keeping machine-specific filesystem paths out of the public checklist.

#### Relationships
- QYW3RDFWNKANH2ZQ

---

### Procedure: Protocol validation
- Action: Verify source data contract
- Spec: RM3100 binary or CSV valid
- Result:
- Status:
- Comment:

#### Instructions
The browser owns this row. A live Pass requires a valid RM3100 revision control frame within the `0xA5 0x5A` binary framing contract. A replay Pass requires finite `elapsed_s`, `x_uT`, `y_uT`, and `z_uT` columns. Source selection and protocol validation are separate so a chosen device or file cannot be mistaken for proven usable data.

#### Relationships
- 7EWFJES5AKF3QHY8

---

### Procedure: Collection controller
- Action: Arm browser readiness watcher
- Spec: Three gates watched
- Result:
- Status:
- Comment:

#### Instructions
After binding the instance and validating a source, press `Arm collector` in the browser page. Pass means that page is polling the three preparation/capture pairs. Arming never starts a measurement by itself. A human preparation Pass must first propagate Other to its paired capture row; the browser treats that Other state as the collection request. Disarming changes this row to Other and leaves all completed evidence unchanged.

#### Relationships
- C5XQ67YZKND4THJ5

## Section: Acquisition

### Procedure: Prep stationary baseline
- Action: Stabilize sensor
- Spec: Ready for 15 s baseline
- Result:
- Status:
- Comment:

#### Instructions
This is collection type 1. Place the sensor on a stable nonmagnetic support, secure the cable so it cannot tug the board, and keep nearby objects stationary. The live method uses TMRC `0x96` and cycle count 200. It first records a 3-second zero interval, then retains 15 seconds. Arm the browser collector and press Pass only when the physical setup is ready. The relationship queues `Stationary baseline capture`; the browser configures the stopped device and anchors its clock to the first valid post-START sample batch.

#### Relationships
- DSXNJZ8XD12EDHJ1
- passPropagateValidatedOther 348HW297YMMF8GRQ

---

### Procedure: Stationary baseline capture
- Action: Run 15 s baseline
- Spec: Browser completes capture
- Result:
- Status:
- Comment:

#### Instructions
This row is browser-owned. Other means the preparation relationship has queued the method. Watch the browser's large cue panel: hold the sensor, cable, and nearby objects unchanged through ZERO and RETAIN. Pass is written only after sample validation, calculations, PNG plots, normalized CSV, collection JSON, session index, and report manifest have all been stored. It does not grade the field against an external limit.

#### Relationships
- 348HW297YMMF8GRQ

---

### Procedure: Prep timed field change
- Action: Arrange field change
- Spec: Ready for timed sequence
- Result:
- Status:
- Comment:

#### Instructions
This is collection type 2. Keep the sensor fixed. Choose one ordinary object that produces a visible magnetic response and define repeatable start and near positions without prescribing a universal distance. The live method uses TMRC `0x92` and cycle count 125: hold the start position for a 3-second zero interval, approach during retained seconds 0-5, hold during seconds 5-15, and return during seconds 15-20. Arm the browser collector, place everything at the initial condition, then press Pass and follow its cues.

#### Relationships
- 9TSAVTBNYR7B60H4
- passPropagateValidatedOther X813JV8G3PSNNKSA

---

### Procedure: Timed field change capture
- Action: Run 20 s field change
- Spec: Browser completes capture
- Result:
- Status:
- Comment:

#### Instructions
This row is browser-owned. Other means queued or active. The browser displays and records ZERO, APPROACH, HOLD, and RETURN phase transitions. START command time, first valid sample-batch time, retained timing, and completion time are distinct fields in the collection JSON. Pass appears only after the evidence package is complete.

#### Relationships
- X813JV8G3PSNNKSA

---

### Procedure: Prep spectral occupancy
- Action: Stabilize for spectrum
- Spec: Ready for 30 s spectrum
- Result:
- Status:
- Comment:

#### Instructions
This is collection type 3. Fix the sensor and cable in place and define the ordinary operating condition to observe. The live method uses TMRC `0x92` and cycle count 100: a 3-second zero interval followed by 30 retained seconds. That retained interval supplies overlapping, approximately one-second FFT windows. Arm the browser collector and press Pass only when the condition can remain unchanged for the complete run.

#### Relationships
- ZFZ1N9DM5CE9G74N
- passPropagateValidatedOther 6TWV98VEZTAMZ18G

---

### Procedure: Spectral occupancy capture
- Action: Run 30 s spectrum
- Spec: Browser completes capture
- Result:
- Status:
- Comment:

#### Instructions
This row is browser-owned. Other means queued or active. Keep the defined condition unchanged through the browser's ZERO and RETAIN cues. Pass means the capture, FFT calculations, percentile bands, maximum-cap plot, source CSV, and JSON sidecars were accepted by Checklist Assistant.

#### Relationships
- 6TWV98VEZTAMZ18G

## Section: Analysis

### Procedure: Collection register
- Action: Update session index
- Spec: Session index updated
- Result:
- Status:
- Comment:

#### Instructions
The browser updates this row after every successful collection. `reports/<instance_id>/images/summary.json` lists each method, acquisition mode, validation outcome, timing basis, settings, source CSV, per-collection summary, plots, and relevant checklist addresses. The server copies that index into the next generated report.

#### Relationships
- C0Z8Y9EVWMBN4NNY

---

### Procedure: Latest mean field vector
- Action: Summarize latest vector
- Spec: Measurement recorded
- Result:
- Status:
- Comment:

#### Instructions
Report the arithmetic mean X, Y, and Z components for the latest retained collection. Orientation, zero method, offsets, nearby magnetic material, and calibration state affect these values. Retrieve earlier results through the session index rather than replacing their evidence.

#### Relationships
- H1YDZ84QZJBR3S54

---

### Procedure: Latest field magnitude
- Action: Calculate latest magnitude
- Spec: Measurement recorded
- Result:
- Status:
- Comment:

#### Instructions
Report the magnitude of the arithmetic mean field vector for the latest retained collection. Pass means that a finite value was calculated; it does not establish conformance with an external magnetic-field limit.

#### Relationships
- WMP4BVN4TKC4QWTK

---

### Procedure: Latest field variation
- Action: Calculate latest variation
- Spec: Measurement recorded
- Result:
- Status:
- Comment:

#### Instructions
Remove each axis mean, then report root-mean-square vector deviation and peak-to-peak magnitude span for the latest retained collection. This describes change within the recorded window without assigning an application-specific threshold.

#### Relationships
- AD9WTYFCEN4Y48P4

---

### Procedure: Latest AC component
- Action: Calculate latest peak
- Spec: Measurement recorded
- Result:
- Status:
- Comment:

#### Instructions
Apply a Hann window to de-meaned axis signals and report the strongest single-sided component at or above 1 Hz. The report records the FFT length and timestamp-derived effective sample rate. Treat a short capture or low-amplitude peak as an observation, not automatic source identification.

#### Relationships
- SAJW6SFEAM43KGSG

## Section: Evidence

### Procedure: Time-series evidence
- Action: Render collection histories
- Spec: PNG files declared
- Result:
- Status:
- Comment:

#### Instructions
The browser renders a three-axis time series for each completed collection, uploads the PNG below `reports/<instance_id>/images/collections/`, and declares its exact relative path in `manifest.json`. The generated HTML report copies and displays the image.

#### Relationships
- 431EX176SXBYADTY

---

### Procedure: Spectrum evidence
- Action: Render collection spectra
- Spec: PNG files declared
- Result:
- Status:
- Comment:

#### Instructions
The browser renders one single-sided amplitude spectrum per completed collection. Each caption records the collection method, sample count, and effective sample rate; the per-collection JSON records the transform length.

#### Relationships
- KJHYB8F8KWTV1CBT

---

### Procedure: Distribution evidence
- Action: Render percentile bands
- Spec: PNG files declared
- Result:
- Status:
- Comment:

#### Instructions
For the dominant varying axis, split the retained data into overlapping Hann-windowed FFT slices and render nested occupancy bands, median and p90 guides, and a highlighted p100 maximum cap. These bands describe how often amplitudes occurred within this run; they are not application limits.

#### Relationships
- GPHQ6DDG33M1CTP3

---

### Procedure: Machine data package
- Action: Attach session evidence
- Spec: Files attached
- Result:
- Status:
- Comment:

#### Instructions
Attach every normalized capture CSV and per-collection JSON plus session `summary.json` through the `chax-report-images-v1` manifest. A report consumer can follow the recorded report-local paths back from the rendered image to its source table, exact method, clock basis, calculations, and checklist rows.

#### Relationships
- 15FN5G8PGACCJNSV
