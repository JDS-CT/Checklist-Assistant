const assert = require("assert");
const core = require("../browser/embedded_core.js");

const sourceAddress = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const targetAddress = "FEDCBA9876543210GHJKMNPQRSTVWXYZ";
const relationships = [
  {
    subject_address_id: sourceAddress,
    predicate: "passPropagateValidatedPass",
    target_address_id: targetAddress
  },
  {
    subject_address_id: sourceAddress,
    predicate: "otherPropagateValidatedOther",
    target_address_id: targetAddress
  },
  {
    subject_address_id: sourceAddress,
    predicate: "failPropagateValidatedFail",
    target_address_id: targetAddress
  }
];

function config(profile, value) {
  return {
    profile,
    value,
    passMax: 4,
    failMin: 7,
    decimals: 2,
    unit: "unit",
    sourceAddressId: sourceAddress,
    channel: "sensor-0",
    comment: "Synthetic threshold observation",
    relationships
  };
}

assert(core.isValidAddressId(sourceAddress));
assert(!core.isValidAddressId("0123456789ABCDEF"));
assert(!core.isValidAddressId("0123456789ABCDEFGHJKMNPQRSTVWXYI"));

assert.strictEqual(core.classifyHigh(4, 4, 7), "Pass");
assert.strictEqual(core.classifyHigh(4.01, 4, 7), "Other");
assert.strictEqual(core.classifyHigh(7, 4, 7), "Fail");
assert.strictEqual(core.classifyHigh(NaN, 4, 7), "NA");
assert.strictEqual(core.classifyHigh(5, 7, 4), "NA");

assert.deepStrictEqual(
  core.parseValidatedPropagation("failPropagateValidatedOther"),
  { subjectStatus: "Fail", targetStatus: "Other" }
);
[
  ["pass", "Pass"],
  ["fail", "Fail"],
  ["na", "NA"],
  ["other", "Other"]
].forEach(([subjectToken, subjectStatus]) => {
  [
    ["Pass", "Pass"],
    ["Fail", "Fail"],
    ["Na", "NA"],
    ["Other", "Other"]
  ].forEach(([targetToken, targetStatus]) => {
    assert.deepStrictEqual(
      core.parseValidatedPropagation(
        subjectToken + "PropagateValidated" + targetToken
      ),
      { subjectStatus, targetStatus }
    );
  });
});
assert.strictEqual(
  core.parseValidatedPropagation("passPropagateAndGatePass"),
  null
);

const e0 = core.simulateObservation(config(core.PROFILE.SENSOR_LINK, 3));
assert.strictEqual(e0.status, "Pass");
assert(e0.nodeOutput.startsWith("channel=sensor-0"));
assert.strictEqual(e0.canonicalUpdates.length, 2);
assert.strictEqual(e0.classificationSite, "Provisioned bridge");
assert.deepStrictEqual(e0.canonicalUpdates[1], {
  address_id: targetAddress,
  status: "Pass"
});

const e1 = core.simulateObservation(config(core.PROFILE.JSONL_EMITTER, 5.6));
assert.strictEqual(e1.status, "Other");
assert.strictEqual(e1.canonicalUpdates[0].result, "5.60 unit");
assert(!Object.prototype.hasOwnProperty.call(e1.canonicalUpdates[0], "status"));
assert.strictEqual(e1.canonicalUpdates[1].status, "Other");
assert.strictEqual(e1.canonicalUpdates[2].status, "Other");
assert.strictEqual(e1.classificationSite, "Aggregator");
assert(!e1.nodeOutput.includes("\"status\""));
assert(!e1.nodeOutput.includes(targetAddress));

const e2 = core.simulateObservation(config(core.PROFILE.PREDICATE_MICRO, 8));
assert.strictEqual(e2.status, "Fail");
assert(e2.nodeOutput.includes(targetAddress));
assert.strictEqual(e2.canonicalUpdates[1].status, "Fail");
assert.strictEqual(e2.classificationSite, "E2 compact provisioned rule");
assert(!e2.canonicalJsonl.includes("timestamp"));
assert(!e2.canonicalJsonl.includes("entity_id"));

const state = {};
core.applyUpdates(state, e2.canonicalUpdates);
const snapshot = core.encodeSnapshot(state, [sourceAddress, targetAddress]);
const rows = snapshot.trim().split("\n").map(JSON.parse);
assert.strictEqual(rows.length, 2);
assert.deepStrictEqual(Object.keys(rows[0]), [
  "address_id", "result", "status", "comment"
]);
assert.strictEqual(rows[1].result, "");
assert.strictEqual(rows[1].status, "Fail");

console.log("embedded_core_test ok");
