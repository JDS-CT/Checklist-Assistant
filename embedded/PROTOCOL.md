# Candidate CHAX Embedded Interoperability Profile

Status: non-normative prototype, intended for review before promotion into the
main specification.

## 1. Scope

This profile covers automatic observations that update a procedure in a
larger CHAX deployment. It deliberately separates physical sensor transport
from canonical checklist state:

```text
sensor -> constrained node -> optional bridge -> authenticated CHAX runtime
```

The CHAX compatibility boundary is the first component that can produce a
validated minimal update for a provisioned runtime address. Everything before
that boundary may use the smallest link appropriate to the hardware.

This avoids requiring procedure text, Markdown, SQLite, HTTP, a report
template, or general predicate parsing on a constrained node.

## 2. Terms

- **Binding:** provisioned association between a sensor channel and one
  canonical `address_id`, plus classification policy.
- **Observation:** one sample or derived value presented to a binding.
- **Update stream:** zero or more minimal state updates produced over time.
- **Snapshot:** one current-state row for every address in a declared report
  scope.
- **Bridge:** component that turns a device-local signal into a CHAX update.
- **Aggregator:** authenticated runtime that validates updates, assigns
  runtime metadata, records history, evaluates unsupported relationships, and
  produces reports.

An update stream is not a report. A snapshot may later be rendered into a
human report without access to the originating sensor.

## 3. Provisioned binding

A provisioner, not the sensor reading, establishes identity. A binding
contains at least:

- a 32-character Crockford Base32 `address_id`;
- the source channel or local sensor identifier;
- a deterministic classification policy;
- a unit and result formatting rule when a result is emitted; and
- an expected update rate or change-only policy.

An embedded node SHOULD store the `address_id` exactly as provisioned. It
SHOULD NOT implement slug or instance hashing merely to recreate an identity
already known by the deployment.

Provisioning is module-scoped. The central deployment selects only the
addresses, compact policies, and relationships required for the assigned
function. The embedded module does not need the complete checklist, unrelated
instructions, or report templates. A deployment may itself use a checklist
procedure to generate, install, connect, and verify one of these derived
modules.

Thresholds are deployment policy derived from the addressed procedure. For
the first fixture, a high-is-bad policy uses:

- value less than or equal to `pass_max`: `Pass`;
- value greater than `pass_max` and less than `fail_min`: `Other`;
- value greater than or equal to `fail_min`: `Fail`; and
- invalid or unavailable sample: `NA`.

This gives the physical indicator mapping requested by the prototype:
`Pass = green`, `Other = yellow`, and `Fail = red`. Color is a view, not
canonical state.

### 3.1 Where result/Spec comparison occurs

The immutable `spec` field is not repeated in each minimal update. The
`address_id` tells the receiving runtime which procedure and Spec the result
belongs to.

- E0 sends a local sample. Its provisioned bridge binds and classifies it.
- Baseline E1 sends `address_id` plus `result`. The aggregator looks up the
  addressed procedure and classifies the result later.
- E1 MAY send `status` only when a classifier was explicitly provisioned.
- E2 stores a compact classifier derived from the procedure policy and can
  classify near the sensor before emitting.

Classification and relationship evaluation are separate capabilities. A
component may compare result with policy without evaluating any relationship,
and an E2 relationship sweep consumes the resulting source status.

## 4. E0 sensor-link profile

An E0 node sends a sample plus enough local identity for a provisioned bridge
to choose the binding. The node is not required to know CHAX IDs or JSON.

Possible links include:

- GPIO, pulse, or analog input physically wired to a bridge;
- UART or USB CDC;
- I2C or SPI;
- CAN or RS-485;
- BLE characteristics;
- low-power radio packets;
- removable storage or periodic wired collection; and
- a vendor-neutral field gateway interface.

No single E0 wire encoding is standardized in this first pass. The link must
define framing, numeric representation, units, integrity checking, and stale
sample behavior. The bridge is responsible for mapping the frame to a binding
and producing the canonical update below.

## 5. E1 addressed-update JSONL profile

An E1 emitter writes UTF-8 JSON Lines, one JSON object followed by LF per
update. Its baseline addressed observation shape is:

```json
{
  "address_id": "0123456789ABCDEFGHJKMNPQRSTVWXYZ",
  "result": "5.60 unit",
  "comment": "Synthetic threshold observation"
}
```

The aggregator uses `address_id` to retrieve the immutable procedure and
perform its configured comparison. If the emitter was explicitly provisioned
with a compact classifier, it may include `status` using the existing Section
10.7.2 minimal-update contract:

```json
{"address_id":"0123456789ABCDEFGHJKMNPQRSTVWXYZ","result":"5.60 unit","status":"Other","comment":"Synthetic threshold observation"}
```

Rules:

- `address_id` MUST be a provisioned, canonical 32-character ID.
- If present, `status` MUST be `Pass`, `Fail`, `NA`, or `Other`.
- `result` and `comment` MUST be valid JSON strings.
- Emitters MAY omit unchanged mutable fields. Baseline E1 emits
  `address_id`, `result`, and optionally `comment`; a classified E1/E2
  may also emit `status`. A propagated target update normally emits only
  `address_id` and `status`.
- Emitters MUST NOT claim the runtime-owned `timestamp` or `entity_id`.
- A receiving connector MUST validate every line and perform writes through
  the normal API or JSONL ingest path.
- Implementations MUST bound line length and define behavior for an
  over-length value. Silent truncation is not allowed.

Serial, files, HTTP bodies, MQTT payloads, CoAP payloads, BLE transfers, and
other carriers may transport the same JSONL. Carrier support does not alter
the update semantics.

## 6. E2 local classification and deterministic relationship subset

E2 is provisioned with a bounded classification policy and may keep a fixed
relationship table. It can therefore flag Pass/Other/Fail near the physical
source, without loading general Spec parsing or the whole checklist.

Its relationship evaluator executes this grammar:

```text
<subjectState>PropagateValidated<objectState>
```

where subject state is `pass`, `fail`, `other`, or `na`, and object
state is `Pass`, `Fail`, `Other`, or `Na`.

For a source update:

1. compare stored source status to the predicate's subject state;
2. ignore inactive predicates;
3. for each active predicate, emit a target minimal update containing only
   `address_id` and `status`; and
4. stop after one sweep. Do not seek a fixpoint.

The reference prototype parses all 16 source-to-target combinations. It does
not implement gates, `Sync`, `Verify`, field propagation, prefill, graph
discovery, or dynamic relationship authoring. Those remain aggregator work.

A deployment MUST NOT evaluate the same relationship independently on both
the E2 device and the aggregator unless it has defined idempotency and
duplicate-history behavior. Provisioning must declare the execution owner.

## 7. Module snapshots and report compatibility

Any embedded device may generate a minimal snapshot when it retains current
state for every address in its declared module scope. The scope is the
authorized subset provisioned onto that device, not the complete checklist.
Each snapshot row contains:

- `address_id`;
- `result`;
- `status`; and
- `comment`.

The current reference server's minimal report mode omits Unknown and NA rows.
This prototype does not silently apply that filter. Until module scope is
carried beside the file, a local embedded file should be called a **minimal
module state snapshot**, not a complete report.

E0 and E1 update streams are imported by an aggregator. The aggregator then
owns report timing, snapshot scope, human rendering, canonical runtime
`timestamp`, and authenticated `entity_id`.

## 8. Reliability and security requirements

- Treat every sensor and bridge input as untrusted data.
- Keep long-lived server credentials off E0 nodes. Prefer authentication at a
  managed bridge.
- Bound buffers, procedure counts, relationship counts, and retry queues at
  compile time or provisioning time.
- Define fail-closed behavior for invalid bindings and malformed frames.
- Surface stale, disconnected, overflowed, or uncalibrated sensors as a
  diagnosable condition. Do not silently preserve green/Pass indefinitely.
- Rate-limit noisy inputs before they create unbounded history.
- Use carrier-appropriate integrity protection. A UART checksum, CAN CRC, TLS,
  and signed provisioning solve different problems and are not substitutes.
- Never store report templates or instructions on a device that does not need
  to render or guide work.

Exactly-once delivery is not assumed. The existing minimal update has no event
identifier, device sequence, or observation timestamp. A connector MAY carry
those in its own framing, logs, or procedure-specific mapping. They are not
added to canonical minimal JSONL by this profile.

## 9. Conformance levels proposed for review

- **E0 bridge-compatible:** documented device link plus a conforming bridge
  that emits E1 updates.
- **E1 update-compatible:** emits valid minimal-update JSONL for provisioned
  addresses.
- **E2 evaluator-compatible:** E1 plus the fixed validated-propagation subset
  and one-sweep behavior.
- **E3 report-compatible:** ingests updates, owns runtime metadata and history,
  and emits a retrievable machine snapshot plus a human-readable view.

These names are placeholders. They should not become badges until golden
fixtures round-trip through the main reference implementation.
