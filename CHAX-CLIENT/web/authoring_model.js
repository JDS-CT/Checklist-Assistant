(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ChaxAuthoringModel = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const FIELD_ORDER = ["Action", "Spec", "Result", "Status", "Comment"];
  const STATUS_VALUES = new Set(["Pass", "Fail", "NA", "Other"]);
  const WINDOWS_INVALID_NAME = /[<>:"/\\|?*]/;
  const SLUG_ID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{16}$/;
  const PREDICATE_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,127}$/;
  const CANONICAL_PREDICATE_PATTERN =
    /^(Bool|pass|fail|other|na|Pass|Fail|Other|Na|NA|Result|Status|Comment|Section|Action|Spec|Procedure|Instructions|Timestamp)(Propagate|Sync|Verify|Search)(Validated|Implied|Assumed|AndGate|OrGate|Prefill)(Pass|Fail|Other|Na|NA|Result|Status|Comment|Section|Action|Spec|Procedure|Instructions|Timestamp)$/;
  const PREDICATE_FIELD_OPTIONS = [
    { value: "Result", label: "Result" },
    { value: "Status", label: "Status" },
    { value: "Comment", label: "Comment" },
    { value: "Section", label: "Section" },
    { value: "Action", label: "Action" },
    { value: "Spec", label: "Spec" },
    { value: "Procedure", label: "Procedure" },
    { value: "Instructions", label: "Instructions" },
    { value: "Timestamp", label: "Timestamp" },
  ];
  const PREDICATE_SUBJECT_OPTIONS = [
    { value: "Bool", label: "Bool" },
    { value: "pass", label: "Pass" },
    { value: "fail", label: "Fail" },
    { value: "other", label: "Other" },
    { value: "na", label: "NA" },
    ...PREDICATE_FIELD_OPTIONS,
  ];
  const PREDICATE_RELATION_OPTIONS = [
    { value: "Propagate", label: "Propagate" },
    { value: "Sync", label: "Sync" },
    { value: "Verify", label: "Verify" },
    { value: "Search", label: "Search" },
  ];
  const PREDICATE_TYPE_OPTIONS = [
    { value: "Validated", label: "Validated" },
    { value: "Implied", label: "Implied" },
    { value: "Assumed", label: "Assumed" },
    { value: "AndGate", label: "AndGate" },
    { value: "OrGate", label: "OrGate" },
    { value: "Prefill", label: "Prefill" },
  ];
  const PREDICATE_OBJECT_OPTIONS = [
    { value: "Pass", label: "Pass" },
    { value: "Fail", label: "Fail" },
    { value: "Other", label: "Other" },
    { value: "Na", label: "NA" },
    ...PREDICATE_FIELD_OPTIONS,
  ];

  function buildCanonicalPredicateToken(subjectState, relation, type, objectState) {
    if (!subjectState || !relation || !type || !objectState) return "";
    return `${subjectState}${relation}${type}${objectState}`;
  }

  function parseCanonicalPredicateToken(token) {
    const match = String(token || "").trim().match(CANONICAL_PREDICATE_PATTERN);
    if (!match) return null;
    const subjectLower = match[1].toLowerCase();
    return {
      subjectState: ["pass", "fail", "other", "na"].includes(subjectLower)
        ? subjectLower
        : match[1],
      relation: match[2],
      type: match[3],
      objectState: match[4] === "NA" ? "Na" : match[4],
    };
  }

  function scalarLength(value) {
    return Array.from(String(value || "")).length;
  }

  function createFinding(severity, code, message, line, procedure) {
    return {
      severity,
      code,
      message,
      line: Number.isFinite(line) ? line : 1,
      procedure: procedure || "",
    };
  }

  function parseRelationshipEntry(value, line) {
    const raw = String(value || "").trim();
    if (SLUG_ID_PATTERN.test(raw)) {
      return { kind: "identity", raw, slugId: raw, line: Number(line || 0) };
    }
    const match = /^(\S+)\s+(\S+)$/.exec(raw);
    if (match && PREDICATE_PATTERN.test(match[1]) && SLUG_ID_PATTERN.test(match[2])) {
      return {
        kind: "predicate",
        raw,
        predicate: match[1],
        targetSlugId: match[2],
        line: Number(line || 0),
      };
    }
    return { kind: "unrecognized", raw, line: Number(line || 0) };
  }

  function relationshipBoundary(lines, relationshipsIndex) {
    for (let index = relationshipsIndex + 1; index < lines.length; index += 1) {
      if (/^#{1,3}\s/.test(lines[index].trim())) return index;
    }
    return lines.length;
  }

  function addChecklistRelationship(markdown, sourceProcedureLine, predicate, targetSlugId) {
    const token = String(predicate || "").trim();
    const target = String(targetSlugId || "").trim();
    if (!PREDICATE_PATTERN.test(token)) {
      throw new Error("Predicate token must match [A-Za-z][A-Za-z0-9_]{0,127}.");
    }
    if (!SLUG_ID_PATTERN.test(target)) {
      throw new Error("Relationship target must be an exact 16-character Slug ID.");
    }

    const parsed = parseChecklistMarkdown(markdown);
    const procedure = parsed.procedures.find((item) => item.line === Number(sourceProcedureLine));
    if (!procedure || !procedure.relationshipsLine) {
      throw new Error("The source procedure needs a Relationships subsection before a connection can be added.");
    }
    const relationship = `${token} ${target}`;
    if (procedure.relationshipEntries.some((entry) => entry.raw === relationship)) {
      return { markdown: parsed.source, added: false, relationship };
    }

    const lines = parsed.source.split("\n");
    const relationshipsIndex = procedure.relationshipsLine - 1;
    const boundary = relationshipBoundary(lines, relationshipsIndex);
    let insertIndex = relationshipsIndex + 1;
    while (insertIndex < boundary && /^-\s*/.test(lines[insertIndex].trim())) {
      insertIndex += 1;
    }
    lines.splice(insertIndex, 0, `- ${relationship}`);
    return { markdown: lines.join("\n"), added: true, relationship };
  }

  function removeChecklistRelationship(markdown, sourceProcedureLine, predicate, targetSlugId) {
    const token = String(predicate || "").trim();
    const target = String(targetSlugId || "").trim();
    const parsed = parseChecklistMarkdown(markdown);
    const procedure = parsed.procedures.find((item) => item.line === Number(sourceProcedureLine));
    if (!procedure || !procedure.relationshipsLine) {
      return { markdown: parsed.source, removed: false };
    }

    const expected = `- ${token} ${target}`;
    const lines = parsed.source.split("\n");
    const relationshipsIndex = procedure.relationshipsLine - 1;
    const boundary = relationshipBoundary(lines, relationshipsIndex);
    for (let index = relationshipsIndex + 1; index < boundary; index += 1) {
      if (lines[index].trim() === expected) {
        lines.splice(index, 1);
        return { markdown: lines.join("\n"), removed: true };
      }
    }
    return { markdown: parsed.source, removed: false };
  }

  function starterMarkdown(kind, dateOverride) {
    const date = dateOverride || new Date().toISOString().slice(0, 10);
    if (kind === "blank") {
      return [
        "---",
        "Checklist: new-checklist",
        "Version: 0.1.0",
        `Date: ${date}`,
        "---",
        "",
        "# Checklist: new-checklist",
        "",
        "## Section: _meta",
        "",
        "### Procedure: Checklist metadata",
        "- Action: Define checklist scope",
        "- Spec: Scope documented",
        "- Result:",
        "- Status:",
        "- Comment:",
        "",
        "#### Instructions",
        "Describe the purpose, intended operator, required assets, and known limits.",
        "",
        "#### Relationships",
        "",
      ].join("\n");
    }

    if (kind === "review") {
      return [
        "---",
        "Checklist: document-review",
        "Version: 0.1.0",
        `Date: ${date}`,
        "---",
        "",
        "# Checklist: document-review",
        "",
        "## Section: _meta",
        "",
        "### Procedure: Checklist metadata",
        "- Action: Define review scope",
        "- Spec: Scope documented",
        "- Result:",
        "- Status:",
        "- Comment:",
        "",
        "#### Instructions",
        "Record the document type, intended reviewer, and acceptance boundary.",
        "",
        "#### Relationships",
        "",
        "## Section: Review",
        "",
        "### Procedure: Required fields",
        "- Action: Check required fields",
        "- Spec: All fields complete",
        "- Result:",
        "- Status:",
        "- Comment:",
        "",
        "#### Instructions",
        "Confirm every required field is present and contains an unambiguous value.",
        "",
        "#### Relationships",
        "",
        "---",
        "",
        "### Procedure: Final disposition",
        "- Action: Record disposition",
        "- Spec: Decision documented",
        "- Result:",
        "- Status:",
        "- Comment:",
        "",
        "#### Instructions",
        "Record the decision and describe any follow-up work in the comment.",
        "",
        "#### Relationships",
        "",
      ].join("\n");
    }

    return [
      "---",
      "Checklist: equipment-readiness",
      "Version: 0.1.0",
      `Date: ${date}`,
      "---",
      "",
      "# Checklist: equipment-readiness",
      "",
      "## Section: _meta",
      "",
      "### Procedure: Checklist metadata",
      "- Action: Define readiness scope",
      "- Spec: Scope documented",
      "- Result:",
      "- Status:",
      "- Comment:",
      "",
      "#### Instructions",
      "Describe the equipment boundary, intended operator, and prerequisites.",
      "",
      "#### Relationships",
      "",
      "## Section: Readiness",
      "",
      "### Procedure: Work area condition",
      "- Action: Inspect work area",
      "- Spec: Clear and accessible",
      "- Result:",
      "- Status:",
      "- Comment:",
      "",
      "#### Instructions",
      "Confirm the work area is clear, accessible, and ready for the planned task.",
      "",
      "#### Relationships",
      "",
      "---",
      "",
      "### Procedure: Control response",
      "- Action: Verify control response",
      "- Spec: Response observed",
      "- Result:",
      "- Status:",
      "- Comment:",
      "",
      "#### Instructions",
      "Operate the normal control once and record the observed response.",
      "",
      "#### Relationships",
      "",
    ].join("\n");
  }

  function parseChecklistMarkdown(markdown) {
    const source = String(markdown || "").replace(/\r\n?/g, "\n");
    const lines = source.split("\n");
    const findings = [];
    const sections = [];
    const frontMatter = {};
    let checklist = "";
    let checklistLine = 1;
    let checklistCount = 0;
    let currentSection = null;
    let currentProcedure = null;
    let mode = "body";
    let inFrontMatter = lines[0] && lines[0].trim() === "---";
    let frontMatterClosed = !inFrontMatter;

    function addFinding(severity, code, message, line, procedure) {
      findings.push(createFinding(severity, code, message, line, procedure));
    }

    function validateLength(label, value, max, line, procedure) {
      if (scalarLength(value) > max) {
        addFinding(
          "error",
          `${label.toUpperCase()}_TOO_LONG`,
          `${label} exceeds the ${max}-character specification limit.`,
          line,
          procedure
        );
      }
    }

    function finalizeProcedure() {
      const procedure = currentProcedure;
      if (!procedure) return;

      if (!procedure.section || procedure.section === "(missing section)") {
        addFinding(
          "error",
          "MISSING_SECTION",
          "Procedure must follow a Section heading.",
          procedure.line,
          procedure.name
        );
      }
      if (!procedure.name) {
        addFinding("error", "MISSING_PROCEDURE", "Procedure heading needs a name.", procedure.line);
      }
      if (procedure.nextField < FIELD_ORDER.length) {
        addFinding(
          "error",
          "MISSING_FIELDS",
          `Procedure requires ${FIELD_ORDER.slice(procedure.nextField).join(", ")} in canonical order.`,
          procedure.line,
          procedure.name
        );
      }
      if (!procedure.fields.Action) {
        addFinding("error", "EMPTY_ACTION", "Action must be non-empty.", procedure.line, procedure.name);
      }
      if (!procedure.fields.Spec) {
        addFinding("error", "EMPTY_SPEC", "Spec must be non-empty in the reference parser.", procedure.line, procedure.name);
      }
      if (!procedure.instructionsSeen) {
        addFinding(
          "error",
          "MISSING_INSTRUCTIONS",
          "Add an Instructions subsection after the five fields.",
          procedure.line,
          procedure.name
        );
      }
      if (!procedure.relationshipsSeen) {
        addFinding(
          "warning",
          "MISSING_RELATIONSHIPS",
          "New authoring should include an empty Relationships subsection.",
          procedure.line,
          procedure.name
        );
      }

      procedure.instructions = procedure.instructionLines.join("\n").replace(/^\s*\n|\n\s*$/g, "").trim();
      validateLength("Procedure", procedure.name, 32, procedure.line, procedure.name);
      validateLength("Action", procedure.fields.Action, 32, procedure.fieldLines.Action || procedure.line, procedure.name);
      validateLength("Spec", procedure.fields.Spec, 32, procedure.fieldLines.Spec || procedure.line, procedure.name);
      validateLength("Instructions", procedure.instructions, 4096, procedure.instructionsLine || procedure.line, procedure.name);

      const status = procedure.fields.Status;
      if (status && !STATUS_VALUES.has(status)) {
        addFinding(
          "error",
          "INVALID_STATUS",
          "Status must be empty or one of Pass, Fail, NA, Other.",
          procedure.fieldLines.Status || procedure.line,
          procedure.name
        );
      }
      for (const field of ["Result", "Status", "Comment"]) {
        if (procedure.fields[field]) {
          addFinding(
            "warning",
            "TEMPLATE_STATE_PRESENT",
            `${field} is normally empty in an authored template.`,
            procedure.fieldLines[field] || procedure.line,
            procedure.name
          );
        }
      }

      currentProcedure = null;
      mode = "body";
    }

    function startSection(name, line) {
      finalizeProcedure();
      const safeName = name || "(missing section name)";
      currentSection = { name: safeName, line, procedures: [] };
      sections.push(currentSection);
      if (!name) {
        addFinding("error", "EMPTY_SECTION", "Section heading needs a name.", line);
      }
      validateLength("Section", name, 64, line);
    }

    function startProcedure(name, line) {
      finalizeProcedure();
      if (!currentSection) {
        currentSection = { name: "(missing section)", line, procedures: [] };
        sections.push(currentSection);
      }
      currentProcedure = {
        name: name || "(missing procedure name)",
        section: currentSection.name,
        line,
        fields: { Action: "", Spec: "", Result: "", Status: "", Comment: "" },
        fieldLines: {},
        nextField: 0,
        instructionsSeen: false,
        instructionsLine: 0,
        instructionLines: [],
        relationshipsSeen: false,
        relationshipsLine: 0,
        relationships: [],
        relationshipEntries: [],
      };
      currentSection.procedures.push(currentProcedure);
      mode = "fields";
      if (!name) {
        addFinding("error", "EMPTY_PROCEDURE", "Procedure heading needs a name.", line);
      }
    }

    for (let index = 0; index < lines.length; index += 1) {
      const raw = lines[index];
      const trimmed = raw.trim();
      const lineNumber = index + 1;

      if (raw.includes("\t")) {
        addFinding("error", "TAB_CHARACTER", "Tabs are not allowed in canonical text fields.", lineNumber);
      }

      if (inFrontMatter) {
        if (index > 0 && trimmed === "---") {
          inFrontMatter = false;
          frontMatterClosed = true;
          continue;
        }
        if (index === 0) continue;
        const meta = /^([^:]+):\s*(.*)$/.exec(trimmed);
        if (meta) frontMatter[meta[1].trim()] = meta[2].trim();
        continue;
      }

      if (mode === "instructions") {
        if (!trimmed.startsWith("#")) {
          currentProcedure.instructionLines.push(raw);
          continue;
        }
        mode = "body";
      } else if (mode === "relationships") {
        if (!trimmed.startsWith("#")) {
          if (!trimmed || trimmed === "---") continue;
          if (trimmed.startsWith("-")) {
            const relationship = trimmed.replace(/^-\s*/, "");
            currentProcedure.relationships.push(relationship);
            currentProcedure.relationshipEntries.push(
              parseRelationshipEntry(relationship, lineNumber)
            );
          } else {
            addFinding(
              "error",
              "INVALID_RELATIONSHIP_LINE",
              "Relationship lines must be bullets.",
              lineNumber,
              currentProcedure.name
            );
          }
          continue;
        }
        mode = "body";
      }

      if (!trimmed || trimmed === "---") continue;

      if (trimmed.startsWith("# Checklist:")) {
        finalizeProcedure();
        checklistCount += 1;
        const name = trimmed.slice("# Checklist:".length).trim();
        if (!name) addFinding("error", "EMPTY_CHECKLIST", "Checklist heading needs a name.", lineNumber);
        if (checklist && name && checklist !== name) {
          addFinding("error", "CHECKLIST_MISMATCH", "Checklist headings must use one consistent name.", lineNumber);
        }
        if (!checklist) {
          checklist = name;
          checklistLine = lineNumber;
        }
        continue;
      }

      if (/^#\s+/.test(trimmed)) {
        finalizeProcedure();
        checklistCount += 1;
        const name = trimmed.replace(/^#\s+/, "").trim();
        if (!checklist) {
          checklist = name;
          checklistLine = lineNumber;
        }
        addFinding(
          "warning",
          "COMPAT_CHECKLIST_HEADING",
          "Use the canonical '# Checklist: <name>' heading.",
          lineNumber
        );
        continue;
      }

      if (trimmed.startsWith("## Section:")) {
        startSection(trimmed.slice("## Section:".length).trim(), lineNumber);
        continue;
      }

      if (/^##\s+/.test(trimmed)) {
        startSection(trimmed.replace(/^##\s+/, "").trim(), lineNumber);
        addFinding(
          "warning",
          "COMPAT_SECTION_HEADING",
          "Use the canonical '## Section: <name>' heading.",
          lineNumber
        );
        continue;
      }

      if (trimmed.startsWith("### Procedure:")) {
        startProcedure(trimmed.slice("### Procedure:".length).trim(), lineNumber);
        continue;
      }

      if (/^###\s+/.test(trimmed)) {
        startProcedure(trimmed.replace(/^###\s+/, "").trim(), lineNumber);
        addFinding(
          "warning",
          "COMPAT_PROCEDURE_HEADING",
          "Use the canonical '### Procedure: <name>' heading.",
          lineNumber,
          currentProcedure.name
        );
        continue;
      }

      if (/^####\s+/.test(trimmed)) {
        if (!currentProcedure) {
          addFinding("error", "ORPHAN_SUBSECTION", "Subsection must follow a procedure.", lineNumber);
          continue;
        }
        const heading = trimmed.replace(/^####\s+/, "").trim();
        if (heading === "Instructions") {
          if (currentProcedure.nextField < FIELD_ORDER.length) {
            addFinding(
              "error",
              "INSTRUCTIONS_BEFORE_FIELDS",
              "Instructions must follow all five fields.",
              lineNumber,
              currentProcedure.name
            );
          }
          currentProcedure.instructionsSeen = true;
          currentProcedure.instructionsLine = lineNumber;
          mode = "instructions";
        } else if (heading === "Relationships") {
          if (!currentProcedure.instructionsSeen) {
            addFinding(
              "error",
              "RELATIONSHIPS_BEFORE_INSTRUCTIONS",
              "Relationships must follow Instructions.",
              lineNumber,
              currentProcedure.name
            );
          }
          currentProcedure.relationshipsSeen = true;
          currentProcedure.relationshipsLine = lineNumber;
          mode = "relationships";
        } else {
          addFinding(
            "error",
            "UNKNOWN_SUBSECTION",
            `Unknown procedure subsection '${heading}'.`,
            lineNumber,
            currentProcedure.name
          );
        }
        continue;
      }

      if (trimmed.startsWith("-")) {
        if (!currentProcedure) {
          addFinding("error", "ORPHAN_BULLET", "Field bullet must follow a procedure.", lineNumber);
          continue;
        }
        const match = /^-\s*([^:]+):\s*(.*)$/.exec(trimmed);
        const expected = FIELD_ORDER[currentProcedure.nextField];
        if (!match || !expected) {
          addFinding(
            "error",
            "UNEXPECTED_BULLET",
            expected ? `Expected '${expected}' field.` : "Unexpected field after Comment.",
            lineNumber,
            currentProcedure.name
          );
          continue;
        }
        const field = match[1].trim();
        const value = match[2].trim();
        if (field !== expected) {
          addFinding(
            "error",
            "FIELD_ORDER",
            `Expected '${expected}', found '${field}'.`,
            lineNumber,
            currentProcedure.name
          );
          const knownIndex = FIELD_ORDER.indexOf(field);
          if (knownIndex < 0) continue;
          currentProcedure.nextField = knownIndex;
        }
        const acceptedField = FIELD_ORDER[currentProcedure.nextField];
        currentProcedure.fields[acceptedField] = value;
        currentProcedure.fieldLines[acceptedField] = lineNumber;
        currentProcedure.nextField += 1;
        mode = "fields";
        continue;
      }

      addFinding(
        "error",
        "UNRECOGNIZED_LINE",
        "Line is outside the canonical checklist structure.",
        lineNumber,
        currentProcedure ? currentProcedure.name : ""
      );
    }

    finalizeProcedure();

    if (!frontMatterClosed) {
      addFinding("error", "UNCLOSED_FRONT_MATTER", "Front matter must close with '---'.", 1);
    }
    if (checklistCount === 0 || !checklist) {
      addFinding("error", "MISSING_CHECKLIST", "Add one '# Checklist: <name>' heading.", 1);
    }
    if (checklistCount > 1) {
      addFinding("error", "DUPLICATE_CHECKLIST", "Checklist heading must appear exactly once.", checklistLine);
    }
    if (checklist) {
      validateLength("Checklist", checklist, 128, checklistLine);
      if (WINDOWS_INVALID_NAME.test(checklist) || /[. ]$/.test(checklist)) {
        addFinding(
          "error",
          "INVALID_CHECKLIST_NAME",
          "Checklist name must be usable as a Windows folder name.",
          checklistLine
        );
      }
    }
    if (frontMatter.Checklist && checklist && frontMatter.Checklist !== checklist) {
      addFinding(
        "error",
        "FRONT_MATTER_MISMATCH",
        "Front-matter Checklist must match the checklist heading.",
        2
      );
    }

    const procedures = sections.flatMap((section) => section.procedures);
    if (!procedures.length) {
      addFinding("error", "NO_PROCEDURES", "Add at least one procedure block.", checklistLine);
    } else {
      const first = procedures[0];
      if (first.section !== "_meta" || first.name !== "Checklist metadata") {
        addFinding(
          "warning",
          "MISSING_METADATA_ROW",
          "Start with section '_meta' and procedure 'Checklist metadata'.",
          first.line,
          first.name
        );
      }
    }

    const counts = findings.reduce(
      (result, item) => {
        result[item.severity] += 1;
        return result;
      },
      { error: 0, warning: 0, info: 0 }
    );

    return {
      source,
      checklist,
      frontMatter,
      sections,
      procedures,
      findings,
      counts,
      valid: counts.error === 0,
      stats: {
        lines: lines.length,
        characters: scalarLength(source),
        sections: sections.filter((section) => section.name !== "(missing section)").length,
        procedures: procedures.length,
      },
    };
  }

  return {
    CANONICAL_PREDICATE_PATTERN,
    FIELD_ORDER,
    PREDICATE_OBJECT_OPTIONS,
    PREDICATE_PATTERN,
    PREDICATE_RELATION_OPTIONS,
    PREDICATE_SUBJECT_OPTIONS,
    PREDICATE_TYPE_OPTIONS,
    SLUG_ID_PATTERN,
    addChecklistRelationship,
    buildCanonicalPredicateToken,
    parseChecklistMarkdown,
    parseCanonicalPredicateToken,
    parseRelationshipEntry,
    removeChecklistRelationship,
    scalarLength,
    starterMarkdown,
  };
});
