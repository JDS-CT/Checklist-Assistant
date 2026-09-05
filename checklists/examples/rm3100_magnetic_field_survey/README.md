# RM3100 Magnetic Field Survey

This public example turns a generic RM3100-compatible three-axis stream into a hybrid human/machine Checklist Assistant run. Its acquisition and plotting application is ordinary HTML and JavaScript. It does not require Python, Node, npm, pip, a plotting package, or an installed serial library.

The example makes no site-specific, safety, or product-acceptance claim. A specialized derivative should add reviewed mounting, calibration, traceability, and application-specific limits in its own separate asset pack.

## What is portable

Checklist Assistant's native server still supplies the checklist API and formal report generator. Everything specific to this sensor demo runs inside the browser:

- Web Serial opens a user-approved Arduino port and reads the binary stream.
- The browser File API supplies the replay path when live serial is unavailable.
- JavaScript parses signed 24-bit frames and CSV, applies the RM3100 cycle-count gain conversion, calculates statistics and FFTs, and draws PNG plots with Canvas.
- The authenticated Checklist Assistant server stores each browser-generated evidence file below the selected instance and feeds it to the existing report pathway.

Live serial requires a browser that implements the [Web Serial API](https://wicg.github.io/serial/) in a secure context. A local `http://127.0.0.1` or `http://localhost` Checklist Assistant page is a trustworthy local context. Chromium-family desktop browsers commonly expose Web Serial; browsers without it can still run the complete replay, analysis, checklist, and report path. The page detects the capability instead of pretending every browser supplies it.

## Start it

Start Checklist Assistant normally. With the normal port `8080`, open one of these tiny launchers:

- Windows: `launch/windows.cmd`
- macOS: `launch/macos.command`
- Linux: `launch/linux.sh`

Each launcher only opens:

```text
http://127.0.0.1:8080/checklists/examples/rm3100_magnetic_field_survey/browser/index.html
```

If the server uses another port, open the equivalent URL on that port. Sign in directly on the collector page when it has no session, then use its **Open checklist runner** link; the new same-origin tab inherits that browser session. The operating-system launcher has no language interpreter dependency beyond the OS shell already used to open a URL.

## Run a live collection

1. Import this checklist and create or open a fresh run in Checklist Assistant.
2. Copy its 16-character instance ID into the collector and press **Load**. `Collector session` becomes Pass only after the exact row set is retrieved.
3. Press **Connect live sensor** and choose the Arduino in the browser permission prompt. There is no COM-port text field. The collector stops the stream, requests `REVID`, and separately passes `Acquisition source` and `Protocol validation` after it receives the binary revision control frame.
4. Press **Arm collector**. This passes `Collection controller` but starts no measurement.
5. Physically prepare one method, then mark its `Prep ...` row Pass in Checklist Assistant.
6. The checklist's `passPropagateValidatedOther` relationship changes the paired capture row to Other. The armed browser sees that queue state, configures the stopped device, sends START, and shows the timed cues.
7. Wait for the capture row to become Pass. Pass is withheld until the CSV, JSON, PNG, session index, and report manifest have all been stored.
8. Use the normal **Generate HTML Report** action. The report includes the checklist record, inline summary images, machine-readable JSONL, `images/summary.json`, `images/manifest.json`, each normalized source CSV, and each per-collection JSON summary.

For replay, choose a CSV instead of connecting serial. The same readiness relationships, analysis, evidence upload, and report pathway run, but the sidecar identifies the time basis as the file's `elapsed_s` values and makes no live-timing claim.

## By what method

The operator's preparation Pass is a request, not an assumed acquisition timestamp. A live run records these separate events:

1. the browser observes the preparation/capture relationship state;
2. the browser sends `STOP`, applies cycle count and TMRC, verifies TMRC, and leaves the device stopped;
3. the browser records the UTC time immediately before writing `START`;
4. the first valid post-START sample batch establishes the acquisition clock;
5. sample times within each batch are interpolated at the method's nominal profile rate and this clock basis is declared in the collection JSON;
6. the first three seconds define the zero offsets;
7. the retained phase follows the method cues;
8. `STOP`, validation, analysis, rendering, evidence upload, and checklist Pass occur in that order.

That distinction prevents process launch, command write, first received data, and completed evidence from collapsing into one undocumented “started” moment.

## Collection methods

| Type | Human initial condition | Device profile | Retained method after the first valid sample batch |
| --- | --- | --- | --- |
| 1: Stationary baseline | Sensor, cable, and nearby objects fixed | TMRC `0x96`, cycle count 200, nominal 37 Hz | Zero for 3 s, then retain 15 s without changing the condition. |
| 2: Timed field change | Fixed sensor; object at a defined repeatable start position | TMRC `0x92`, cycle count 125, nominal 243 Hz | Zero for 3 s; approach during retained 0-5 s; hold during 5-15 s; return during 15-20 s. |
| 3: Spectral occupancy | Fixed sensor and a defined unchanged operating condition | TMRC `0x92`, cycle count 100, nominal 302 Hz | Zero for 3 s, then retain 30 s for overlapping FFT windows. |

The nominal rate helps interpolate samples delivered in firmware batches. The analysis also derives and reports an effective rate from retained timestamps. Neither number should be presented as calibrated timebase accuracy without a separately reviewed timing validation.

## Live firmware contract

The browser collector is compatible with the included `firmware/rm3100_chax_streamer/rm3100_chax_streamer.ino` and with the earlier speed-test firmware that uses the same commands and frames. The sketch uses Arduino's built-in `Wire` and serial APIs; flashing remains an Arduino development task, but the computer receiving an already-flashed board needs no Arduino tools.

Host-to-device commands are newline terminated:

```text
STOP
CC <decimal-cycle-count>
TMRC <0x92-through-0x9F>
TMRC
REVID
START
```

Data frames begin `0xA5 0x5A`:

- single sample: byte 2 is `9`, followed by 9 data bytes and their XOR checksum;
- batch: byte 2 is `0xB0`, byte 3 is sample count, followed by `count * 9` data bytes and their XOR checksum;
- control: byte 2 is `0xC0` through `0xCF`, byte 3 is payload length, followed by the payload and its XOR checksum.

Each sample is X, Y, and Z as signed, big-endian 24-bit counts. The reference conversion is:

```text
gain = 0.3671 * cycle_count + 1.5
axis_uT = axis_counts / gain
```

The collector verifies the stream through the `REVID` control response before it allows arming. A future firmware revision may add more explicit state acknowledgements without breaking the existing data-frame contract.

## Replay CSV contract

UTF-8 replay CSV requires:

- `elapsed_s`
- `x_uT`
- `y_uT`
- `z_uT`

`mag_uT`, raw counts, zero-relative axes, and milligauss fields are accepted when present. If `mag_uT` is absent it is reconstructed. If zero-relative axes are absent, the replay path subtracts each retained axis mean and records that choice. Extra fields remain a property of the selected source but the attached normalized CSV uses this stable order:

```text
elapsed_s,index,x_counts,y_counts,z_counts,x_uT,y_uT,z_uT,mag_uT,
x_uT_zero,y_uT_zero,z_uT_zero,mag_uT_zero,
x_mG,y_mG,z_mG,mag_mG,x_mG_zero,y_mG_zero,z_mG_zero,mag_mG_zero
```

## Calculations and plots

The browser reports:

- arithmetic mean X, Y, and Z;
- magnitude of that mean vector;
- RMS vector deviation after axis de-meaning;
- peak-to-peak field-magnitude span;
- strongest Hann-windowed, single-sided component at or above 1 Hz;
- an effective sample rate from the median positive timestamp interval;
- overlapping FFT occupancy bands for the dominant varying axis.

The occupancy plot deliberately uses nested blue bands for p0-p100, p25-p90, and p25-p75, with median and p90 guides and a bright maximum cap. It is a distribution of spectral amplitudes within this run, not a pass/fail band.

## Evidence and formal reports

The browser writes one file per authenticated call to `POST /api/v1/workspace/evidence`. The server resolves checklist ownership and the instance, rejects traversal paths and unsupported extensions, limits decoded files to 16 MiB, and writes only below:

```text
checklists/examples/rm3100_magnetic_field_survey/reports/<instance_id>/images/
```

Generated evidence is ignored by Git. A collection produces:

```text
images/
  manifest.json
  summary.json
  collections/<method>-<utc>/
    capture.csv
    summary.json
    time-series.png
    spectrum.png
    occupancy.png
```

`manifest.json` uses `chax-report-images-v1`. The existing HTML report template contains `{{CapturedImages}}`, so Generate HTML Report copies and renders every declared PNG. Its attachments list copies the normalized CSV and JSON sidecars beside the report. Checklist comments also retain their exact report-relative paths.

## Browser-native checks

Loading `browser/index.html` runs parser, signed-24-bit, CSV, FFT-peak, and occupancy checks in the same JavaScript implementation used for a collection. The result appears in **Runtime self-check**. Server-side evidence path and report integration remain covered by the normal CMake/CTest suite.
