# CHAX Embedded Prototype

This folder is an isolated, experimental reference surface for constrained
devices. It does not change the C++ server under `src/` and it is not yet a
normative part of the CHAX specification.

The prototype tests one idea: a device does not have to run Checklist
Assistant to participate in its records. The smallest conforming boundary can
be a bridge that turns a provisioned sensor channel into canonical CHAX
minimal-update JSONL. Devices with more memory can move that boundary onto the
device and optionally execute a deliberately small predicate subset.

## Deployment classes

The resource bands below are design targets, not measured guarantees. Actual
flash and RAM use depends on the compiler, transport stack, buffering policy,
and device SDK.

| Class | Approximate target | Smallest responsibility | Stored locally | Predicate execution |
|---|---:|---|---|---|
| E0 sensor link | 1-16 KB flash, bytes to a few KB RAM | Send a sample and local channel identity to a provisioned bridge | Nothing required | None |
| E1 addressed emitter | 16-64 KB flash, 1-8 KB RAM | Emit `address_id` plus observed `result`; a larger runtime may compare it with the addressed Spec | One or a few bindings | None |
| E2 stateful micro | 64-512 KB flash, 8-128 KB RAM | Apply a compact provisioned classifier, emit status, and optionally buffer module state | Selected bindings, policies, and relationships | Fixed `PropagateValidated` status subset |
| E3 edge aggregator | MB-class storage and RAM | Authenticate writers, ingest updates, maintain history, produce snapshots and human views | Procedure pack or database | Full or deployment-selected engine |

The Arduino Uno R3 example is now a measured E2 target; see its example README
for the exact toolchain and footprint. Uno R4 and RP2040-class boards remain
plausible E2 targets pending equivalent measurements. A 16 KB microcontroller
will usually be E0, or a very narrow E1 when its application and transport
leave enough space.

## Folder map

- [PROTOCOL.md](PROTOCOL.md) defines the candidate interoperability boundary,
  update shape, transport options, and safety rules.
- [PLAN.md](PLAN.md) records the staged implementation and review gates.
- [reference/c](reference/c) contains an allocation-free C99 emitter,
  high-is-bad threshold classifier, and parser for the smallest useful
  `PropagateValidated` status subset.
- [examples/arduino_serial](examples/arduino_serial) demonstrates direct
  serial JSONL without a JSON library.
- [browser](browser) is a no-build simulator for E0, E1, and E2 behavior.
- [tests](tests) contains host-side C and JavaScript conformance tests.

## Try the browser simulator

Open `embedded/browser/index.html` directly in a browser. No server or build
step is required. Select a deployment class and move the synthetic sensor
value through Pass, Other, and Fail ranges. The page shows:

1. what leaves the constrained node,
2. where CHAX classification and relationship evaluation occur,
3. the canonical JSONL updates accepted by a larger deployment, and
4. a downloadable minimal state snapshot.

The browser is an inspection fixture, not a production dashboard.

## Build and test

From the repository root:

```powershell
cmake -S embedded -B out/embedded -G Ninja
cmake --build out/embedded
ctest --test-dir out/embedded --output-on-failure
```

The embedded CMake project is standalone so ordinary server builds do not
compile or package prototype code.

## Current compatibility claim

E1 and E2 emit one JSON object per line using the existing JSONL state-ingest
fields. Baseline E1 proves where an observation belongs without pretending the
small device compared it to Spec:

```jsonl
{"address_id":"0123456789ABCDEFGHJKMNPQRSTVWXYZ","result":"5.60 unit","comment":"Synthetic threshold observation"}
```

An E2 that was provisioned with the compact comparison policy can also assert
status:

```jsonl
{"address_id":"0123456789ABCDEFGHJKMNPQRSTVWXYZ","result":"5.60 unit","status":"Other","comment":"Synthetic threshold observation"}
```

The E0 node is not independently CHAX-compatible. Its provisioned bridge is
the compatibility boundary. In every class, the receiving authenticated
runtime owns `timestamp` and `entity_id`, as required by the main
specification.

An update stream and a report snapshot are different artifacts even when
their lines share fields. E0-E2 produce updates. An aggregator can apply those
updates to canonical state and generate a report sidecar later. Any embedded
module may snapshot only its authorized, provisioned address scope; it never
needs unrelated rows from the parent checklist.
