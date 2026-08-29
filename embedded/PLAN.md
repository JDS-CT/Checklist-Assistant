# Embedded Compatibility Plan

Status: first-pass prototype for review.

## Phase 0: architecture and executable fixture

- [x] Keep all prototype work outside `src/`.
- [x] Separate E0 sensor links, E1 addressed emitters, E2 stateful micros, and E3
  aggregators.
- [x] Reuse the current minimal-update JSONL fields instead of creating a
  competing checklist format.
- [x] Provide allocation-free C99 encoding with no JSON dependency.
- [x] Demonstrate the fixed status path `Pass -> green`, `Other -> yellow`,
  and `Fail -> red`.
- [x] Implement only canonical one-to-one
  `<state>PropagateValidated<State>` rules on E2.
- [x] Provide a browser simulator and host-side tests.

Review gate: decide whether the candidate profile belongs in the normative
specification before assigning a profile version or compatibility badge.

## Phase 1: conformance boundary

- Freeze named profile levels, required/optional fields, and the separate
  ownership of result/Spec classification versus relationship evaluation.
- Add golden JSONL fixtures that are round-tripped through the C++ server's
  JSONL import and report export APIs.
- Document acknowledgements, retries, observation time, and sequence as
  connector/carrier policy without adding them to canonical minimal JSONL.
- Define how a provisioner exports address bindings, thresholds, units, and
  supported relationships to firmware while omitting unrelated checklist
  content.
- Add malformed-input, truncation, disconnect, duplicate, and reboot tests.

Review gate: approve any additive changes to Sections 10 and 13 of the main
specification.

## Phase 2: measured hardware examples

- [x] Compile, upload, and read valid serial JSONL from an Arduino Uno R3 E2
  fixture using a floating analog input.
- Compile and measure a serial E1 build on at least one 16 KB target.
- Compile and measure E2 builds on Uno R4 and RP2040-class boards.
- Add a bounded flash queue example with explicit wear and overflow behavior.
- Add bridge examples for at least two materially different links, such as
  UART and CAN or BLE.
- Record compiler flags, flash, static RAM, maximum stack, message size, and
  sustained update rate for every supported example.

Review gate: publish support only for configurations reproduced in CI or by a
documented hardware test.

## Phase 3: federation and reporting

- Round-trip embedded updates into the reference server and regenerate an
  HTML report plus JSONL sidecar.
- Define snapshot completeness and missing-row behavior for module-scoped
  local reports.
- Add offline reconciliation, clock-quality, and duplicate-delivery policy.
- Evaluate authenticated direct transports such as HTTPS, MQTT, or CoAP for
  devices that can safely hold credentials.
- Define signed provisioning bundles if field replacement and address
  reassignment require them.

## Decisions resolved in first review

1. **Make comparison ownership explicit.** Immutable Spec is not repeated in
   minimal updates. E0 is classified by its bridge. Baseline E1 emits an
   addressed result for the aggregator to compare with the addressed
   procedure. E2 may classify immediately using a compact policy generated
   during provisioning. Relationship evaluation is displayed separately.
2. **Keep observation metadata connector-specific.** No mandatory
   `observed_at`, sequence, or retry envelope is added to canonical JSONL.
   Procedure authors and connectors decide what their application requires.
3. **Support all 16 simple validated mappings.** E2 recognizes every
   `<pass|fail|other|na>PropagateValidated<Pass|Fail|Other|Na>`
   combination, still with one sweep and no gates.
4. **Treat every embedded deployment as a module.** It receives only the
   addresses, compact policies, and relationships needed for its assigned
   function. Snapshot completeness is relative to that declared module scope,
   never the whole parent checklist.
5. **Use Uno R3 as the first physical fixture.** The installed AVR toolchain
   identified the connected board, compiled and uploaded the sketch, and six
   consecutive JSONL lines were read back and validated.

Remaining review gate: choose the exact normative names for E0-E3 and decide
whether the parent deployment should generate embedded provisioning modules
through a dedicated checklist procedure.
