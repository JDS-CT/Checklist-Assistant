const assert = require("assert");
const {
  addChecklistRelationship,
  buildCanonicalPredicateToken,
  parseCanonicalPredicateToken,
  parseChecklistMarkdown,
  removeChecklistRelationship,
  starterMarkdown,
} = require("../CHAX-CLIENT/web/authoring_model.js");

function findingCodes(result) {
  return new Set(result.findings.map((finding) => finding.code));
}

function runTests() {
  assert.strictEqual(
    buildCanonicalPredicateToken("pass", "Propagate", "Validated", "Pass"),
    "passPropagateValidatedPass"
  );
  assert.deepStrictEqual(parseCanonicalPredicateToken("passPropagateValidatedPass"), {
    subjectState: "pass",
    relation: "Propagate",
    type: "Validated",
    objectState: "Pass",
  });
  assert.strictEqual(parseCanonicalPredicateToken("customPredicate"), null);

  const starter = parseChecklistMarkdown(starterMarkdown("simple", "2026-08-20"));
  assert.strictEqual(starter.valid, true, "Simple starter should pass browser structure checks");
  assert.strictEqual(starter.checklist, "equipment-readiness");
  assert.strictEqual(starter.stats.sections, 2);
  assert.strictEqual(starter.stats.procedures, 3);
  assert.strictEqual(starter.procedures[1].fields.Action, "Inspect work area");
  assert.strictEqual(starter.procedures[1].instructions.includes("clear"), true);

  const wrongOrder = parseChecklistMarkdown(
    "# Checklist: wrong-order\n\n" +
      "## Section: Review\n\n" +
      "### Procedure: Field order\n" +
      "- Spec: Ready\n" +
      "- Action: Inspect item\n" +
      "- Result:\n" +
      "- Status:\n" +
      "- Comment:\n\n" +
      "#### Instructions\nInspect the item.\n\n" +
      "#### Relationships\n"
  );
  assert.strictEqual(wrongOrder.valid, false);
  assert(findingCodes(wrongOrder).has("FIELD_ORDER"), "Wrong field order should be reported");

  const longProcedure = starterMarkdown("blank", "2026-08-20").replace(
    "### Procedure: Checklist metadata",
    "### Procedure: This procedure name is longer than thirty two characters"
  );
  const longResult = parseChecklistMarkdown(longProcedure);
  assert(findingCodes(longResult).has("PROCEDURE_TOO_LONG"));

  const tabResult = parseChecklistMarkdown(starterMarkdown("blank", "2026-08-20") + "\n\t");
  assert(findingCodes(tabResult).has("TAB_CHARACTER"));

  const noRelationships = parseChecklistMarkdown(
    starterMarkdown("blank", "2026-08-20").replace("\n#### Relationships\n", "\n")
  );
  assert.strictEqual(noRelationships.valid, true, "Relationships omission is an authoring warning");
  assert(findingCodes(noRelationships).has("MISSING_RELATIONSHIPS"));

  const mismatch = parseChecklistMarkdown(
    starterMarkdown("blank", "2026-08-20").replace("Checklist: new-checklist", "Checklist: another-name")
  );
  assert.strictEqual(mismatch.valid, false);
  assert(findingCodes(mismatch).has("FRONT_MATTER_MISMATCH"));

  const formatted = starterMarkdown("simple", "2026-08-20")
    .replace("#### Relationships\n\n## Section: Readiness", "#### Relationships\n- NF27E878BWRMHJD7\n\n## Section: Readiness")
    .replace("#### Relationships\n\n---", "#### Relationships\n- PBN4E491FEH4EDAB\n\n---")
    .replace(/#### Relationships\n\n$/, "#### Relationships\n- 3TZZFF4DD8JYTQ50\n");
  const formattedResult = parseChecklistMarkdown(formatted);
  const sourceProcedure = formattedResult.procedures[1];
  assert.strictEqual(sourceProcedure.relationshipEntries[0].kind, "identity");
  assert.strictEqual(sourceProcedure.relationshipsLine > sourceProcedure.line, true);

  const added = addChecklistRelationship(
    formatted,
    sourceProcedure.line,
    "BoolVerifyValidatedStatus",
    "3TZZFF4DD8JYTQ50"
  );
  assert.strictEqual(added.added, true);
  assert(
    added.markdown.includes("- BoolVerifyValidatedStatus 3TZZFF4DD8JYTQ50"),
    "Predicate authoring should write the canonical relationship bullet"
  );
  const addedAgain = addChecklistRelationship(
    added.markdown,
    sourceProcedure.line,
    "BoolVerifyValidatedStatus",
    "3TZZFF4DD8JYTQ50"
  );
  assert.strictEqual(addedAgain.added, false, "Exact duplicate relationships should not be added");

  const removed = removeChecklistRelationship(
    added.markdown,
    sourceProcedure.line,
    "BoolVerifyValidatedStatus",
    "3TZZFF4DD8JYTQ50"
  );
  assert.strictEqual(removed.removed, true);
  assert.strictEqual(
    removed.markdown.includes("- BoolVerifyValidatedStatus 3TZZFF4DD8JYTQ50"),
    false,
    "Removing a relationship should leave the rest of the procedure intact"
  );

  assert.throws(
    () => addChecklistRelationship(formatted, sourceProcedure.line, "not-valid!", "3TZZFF4DD8JYTQ50"),
    /Predicate token/
  );

  console.log("authoring_model_test ok");
}

runTests();
