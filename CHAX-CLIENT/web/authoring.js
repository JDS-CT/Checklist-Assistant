(function () {
  "use strict";

  const model = window.ChaxAuthoringModel;
  if (!model) {
    throw new Error("Checklist authoring model did not load.");
  }

  const DRAFT_KEY = "chax_authoring_draft_v1";
  const TOKEN_KEY = "chax_oauth_token";
  const PKCE_KEY = "chax_pkce";
  const CLIENT_ID = "chax-ui-client";
  const CLIENT_SECRET = "chax-ui-secret";
  const TEMPLATE_PRINCIPAL = "template||default";
  const refs = {};
  let parseResult = null;
  let authoritativeResult = null;
  let idsDirty = true;
  let isRegenerating = false;
  let authState = loadSessionJson(TOKEN_KEY);
  let activePanelName = "structure";
  let predicateDraft = null;
  let predicateDrag = null;
  let selectedPredicateKey = "";
  let predicateLayoutFrame = 0;
  let renderFrame = 0;
  let saveTimer = 0;
  let toastTimer = 0;

  function byId(id) {
    return document.getElementById(id);
  }

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function loadSessionJson(key) {
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function tokenIsValid() {
    if (!authState?.access_token) return false;
    if (!authState.expires_in) return true;
    const expiresAt = Number(authState.obtained_at || 0) + Number(authState.expires_in) * 1000;
    return Date.now() + 5000 < expiresAt;
  }

  function showToast(message, kind) {
    refs.toast.textContent = message;
    refs.toast.className = `toast show${kind === "error" ? " error" : ""}`;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      refs.toast.className = "toast";
    }, 3600);
  }

  function safeFileName(name) {
    const normalized = String(name || "checklist")
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
      .replace(/[. ]+$/g, "")
      .replace(/\s+/g, "-");
    return normalized || "checklist";
  }

  function scheduleRender(options) {
    if (!options?.preserveAuthoritative) {
      authoritativeResult = null;
      idsDirty = true;
      predicateDraft = null;
      predicateDrag = null;
      selectedPredicateKey = "";
    }
    refs.openRunnerLink.classList.add("hidden");
    if (renderFrame) cancelAnimationFrame(renderFrame);
    renderFrame = requestAnimationFrame(() => {
      renderFrame = 0;
      renderAll();
    });
    if (!options?.skipSave) scheduleLocalSave();
  }

  function scheduleLocalSave() {
    window.clearTimeout(saveTimer);
    refs.saveIndicator.classList.add("saving");
    refs.saveState.textContent = "Saving local draft...";
    saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({ markdown: refs.editor.value, savedAt: new Date().toISOString() })
        );
        refs.saveIndicator.classList.remove("saving");
        refs.saveState.textContent = "Saved in this browser";
      } catch (error) {
        refs.saveIndicator.classList.remove("saving");
        refs.saveState.textContent = "Local save unavailable";
        console.warn("Local authoring save failed", error);
      }
    }, 280);
  }

  function loadInitialDraft() {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
      if (saved?.markdown) return saved.markdown;
    } catch {
      // Use a starter when local state is unavailable or malformed.
    }
    return model.starterMarkdown("simple");
  }

  function updateLineNumbers() {
    const count = Math.max(1, refs.editor.value.split("\n").length);
    refs.lineNumbers.textContent = Array.from({ length: count }, (_, index) => index + 1).join("\n");
    refs.lineNumbers.scrollTop = refs.editor.scrollTop;
  }

  function appendHighlight(parent, text, className) {
    if (!text) return;
    const node = className ? make("span", className, text) : document.createTextNode(text);
    parent.append(node);
  }

  function highlightMarkdownLine(parent, line) {
    let match = /^(# Checklist:|## Section:|### Procedure:|#### (?:Instructions|Relationships))(.*)$/.exec(line);
    if (match) {
      appendHighlight(parent, match[1], "syntax-heading");
      appendHighlight(parent, match[2], "syntax-heading-value");
      return;
    }
    match = /^(- )(Action|Spec|Result|Status|Comment)(:)(.*)$/.exec(line);
    if (match) {
      appendHighlight(parent, match[1], "syntax-punctuation");
      appendHighlight(parent, match[2], "syntax-field");
      appendHighlight(parent, match[3], "syntax-punctuation");
      appendHighlight(parent, match[4], "syntax-value");
      return;
    }
    match = /^(- )([A-Za-z][A-Za-z0-9_]{0,127})(\s+)([0-9A-HJKMNP-TV-Z]{16})$/.exec(line);
    if (match) {
      appendHighlight(parent, match[1], "syntax-punctuation");
      appendHighlight(parent, match[2], "syntax-predicate");
      appendHighlight(parent, match[3]);
      appendHighlight(parent, match[4], "syntax-id");
      return;
    }
    match = /^(- )([0-9A-HJKMNP-TV-Z]{16})$/.exec(line);
    if (match) {
      appendHighlight(parent, match[1], "syntax-punctuation");
      appendHighlight(parent, match[2], "syntax-id");
      return;
    }
    match = /^([A-Za-z][A-Za-z0-9_-]*)(:)(.*)$/.exec(line);
    if (match) {
      appendHighlight(parent, match[1], "syntax-front-key");
      appendHighlight(parent, match[2], "syntax-punctuation");
      appendHighlight(parent, match[3], "syntax-value");
      return;
    }
    appendHighlight(parent, line, line === "---" ? "syntax-separator" : "");
  }

  function renderSyntaxHighlight() {
    const fragment = document.createDocumentFragment();
    const lines = refs.editor.value.split("\n");
    lines.forEach((line, index) => {
      highlightMarkdownLine(fragment, line);
      if (index < lines.length - 1) fragment.append(document.createTextNode("\n"));
    });
    fragment.append(make("span", "syntax-sentinel", "\u200b"));
    refs.markdownHighlight.replaceChildren(fragment);
    refs.markdownHighlight.scrollTop = refs.editor.scrollTop;
    refs.markdownHighlight.scrollLeft = refs.editor.scrollLeft;
  }

  function updateCursorPosition() {
    const before = refs.editor.value.slice(0, refs.editor.selectionStart);
    const parts = before.split("\n");
    refs.cursorPosition.textContent = `Ln ${parts.length}, Col ${parts[parts.length - 1].length + 1}`;
  }

  function selectLine(lineNumber) {
    const lines = refs.editor.value.split("\n");
    const target = Math.max(1, Math.min(Number(lineNumber || 1), lines.length));
    let start = 0;
    for (let index = 0; index < target - 1; index += 1) {
      start += lines[index].length + 1;
    }
    refs.editor.focus();
    refs.editor.setSelectionRange(start, start + lines[target - 1].length);
    const lineHeight = Number.parseFloat(getComputedStyle(refs.editor).lineHeight) || 21;
    refs.editor.scrollTop = Math.max(0, (target - 3) * lineHeight);
    refs.lineNumbers.scrollTop = refs.editor.scrollTop;
    updateCursorPosition();
  }

  function renderSummary() {
    refs.summaryStrip.replaceChildren();
    for (const [value, label] of [
      [parseResult.stats.sections, "Sections"],
      [parseResult.stats.procedures, "Procedures"],
      [parseResult.counts.error + parseResult.counts.warning, "Findings"],
    ]) {
      const item = make("div", "summary-item");
      item.append(make("strong", "", value), make("span", "", label));
      refs.summaryStrip.append(item);
    }
  }

  function serverRowFor(index) {
    const rows = authoritativeResult?.rows;
    return Array.isArray(rows) ? rows[index] || null : null;
  }

  function renderStructure() {
    refs.structureTree.replaceChildren();
    if (!parseResult.checklist && !parseResult.sections.length) {
      refs.structureTree.append(
        make("div", "empty-preview", "Start with '# Checklist: <name>' and the structure will appear here.")
      );
      return;
    }

    const heading = make("div", "checklist-heading");
    heading.append(make("span", "", "Checklist"), make("strong", "", parseResult.checklist || "Unnamed checklist"));
    refs.structureTree.append(heading);

    let procedureIndex = 0;
    for (const section of parseResult.sections) {
      const sectionBlock = make("article", "section-block");
      const sectionHeading = make("div", "section-heading");
      sectionHeading.append(
        make("strong", "", section.name),
        make("span", "", `${section.procedures.length} procedure${section.procedures.length === 1 ? "" : "s"}`)
      );
      sectionBlock.append(sectionHeading);

      for (const procedure of section.procedures) {
        const currentIndex = procedureIndex;
        procedureIndex += 1;
        const authoritative = serverRowFor(currentIndex);
        const card = make("div", "procedure-card");
        const title = make("div", "procedure-title");
        const jump = make("button", "", procedure.name || "Unnamed procedure");
        jump.type = "button";
        jump.addEventListener("click", () => selectLine(procedure.line));
        title.append(jump, make("span", "", authoritative?.slug_id || `line ${procedure.line}`));
        card.append(title);

        const fields = make("div", "field-grid");
        for (const [label, value, wide] of [
          ["Action", procedure.fields.Action, false],
          ["Spec", procedure.fields.Spec, false],
          ["Instructions", procedure.instructions, true],
        ]) {
          const field = make("div", `field-chip${wide ? " wide" : ""}${value ? "" : " missing"}`);
          field.append(make("b", "", label), make("span", "", value || "Missing"));
          fields.append(field);
        }
        if (authoritative?.slug_id) {
          const identity = make("div", "field-chip wide");
          identity.append(
            make("b", "", "Exact Slug ID"),
            make("span", "", `${authoritative.slug_id} · template address ${authoritative.address_id}`)
          );
          fields.append(identity);
        }
        card.append(fields);
        sectionBlock.append(card);
      }
      refs.structureTree.append(sectionBlock);
    }
  }

  function predicateGraphData() {
    const nodes = parseResult.procedures.map((procedure, index) => {
      const authoritative = serverRowFor(index);
      const identity = procedure.relationshipEntries.find((entry) => entry.kind === "identity");
      return {
        index,
        procedure,
        slugId: authoritative?.slug_id || identity?.slugId || "",
      };
    });
    const nodeBySlug = new Map(nodes.filter((node) => node.slugId).map((node) => [node.slugId, node]));
    const edges = [];
    const lineage = [];
    for (const source of nodes) {
      for (const entry of source.procedure.relationshipEntries) {
        if (entry.kind !== "predicate") continue;
        const edge = {
          source,
          target: nodeBySlug.get(entry.targetSlugId) || null,
          predicate: entry.predicate,
          targetSlugId: entry.targetSlugId,
          line: entry.line,
        };
        if (["slugPredecessor", "slugSuccessor", "addressPredecessor", "addressSuccessor"].includes(entry.predicate)) {
          lineage.push(edge);
        } else {
          edges.push(edge);
        }
      }
    }
    return { nodes, edges, lineage };
  }

  function svgNode(tag, attributes) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes || {})) {
      node.setAttribute(name, String(value));
    }
    return node;
  }

  function predicateEndpoint(nodeIndex, side) {
    const node = refs.predicateNodes.querySelector(`[data-predicate-node-index="${nodeIndex}"]`);
    if (!node) return null;
    const canvasRect = refs.predicateCanvas.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    return {
      x: (side === "source" ? nodeRect.right : nodeRect.left) - canvasRect.left,
      y: nodeRect.top - canvasRect.top + nodeRect.height / 2,
    };
  }

  function predicateCurve(source, target, selfEdge) {
    if (selfEdge) {
      return `M ${source.x} ${source.y} C ${source.x + 58} ${source.y - 54}, ${target.x - 58} ${target.y - 54}, ${target.x} ${target.y}`;
    }
    const bend = Math.max(44, Math.abs(target.x - source.x) * 0.42);
    const sourceControl = source.x + bend;
    const targetControl = target.x - bend;
    return `M ${source.x} ${source.y} C ${sourceControl} ${source.y}, ${targetControl} ${target.y}, ${target.x} ${target.y}`;
  }

  function predicateEdgeKey(edge) {
    return `${edge.source.index}:${edge.line}:${edge.predicate}:${edge.targetSlugId}`;
  }

  function selectPredicateEdge(key) {
    selectedPredicateKey = key;
    predicateDraft = null;
    refs.predicateInspectorShell.open = true;
    renderPredicates();
    window.setTimeout(() => {
      refs.predicateInspectorShell.scrollIntoView({ block: "start" });
    }, 0);
  }

  function appendPredicateLine(source, target, label, className, selfEdge, edge) {
    const key = edge ? predicateEdgeKey(edge) : "";
    const selected = Boolean(key && key === selectedPredicateKey);
    const path = svgNode("path", {
      class: `predicate-edge${className ? ` ${className}` : ""}${selected ? " selected" : ""}`,
      d: predicateCurve(source, target, selfEdge),
    });
    refs.predicateSvg.append(path);
    if (edge) {
      const hitPath = svgNode("path", {
        class: "predicate-edge-hit",
        d: predicateCurve(source, target, selfEdge),
        tabindex: 0,
        role: "button",
        "aria-label": `Inspect ${edge.predicate} from ${procedureLabel(edge.source)} to ${edge.target ? procedureLabel(edge.target) : edge.targetSlugId}`,
      });
      hitPath.addEventListener("click", () => selectPredicateEdge(key));
      hitPath.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectPredicateEdge(key);
        }
      });
      refs.predicateSvg.append(hitPath);
    }
    if (label && !selected) {
      const textNode = svgNode("text", {
        class: `predicate-edge-label${className ? ` ${className}` : ""}${selected ? " selected" : ""}`,
        x: (source.x + target.x) / 2,
        y: (source.y + target.y) / 2 - (selfEdge ? 47 : 7),
      });
      textNode.textContent = label;
      refs.predicateSvg.append(textNode);
    }
  }

  function renderPredicateLines() {
    predicateLayoutFrame = 0;
    if (activePanelName !== "predicates" || !refs.predicateCanvas.offsetWidth) return;
    refs.predicateSvg.classList.toggle("selection-active", Boolean(selectedPredicateKey));
    refs.predicateSvg.replaceChildren();
    const definitions = svgNode("defs");
    for (const [id, color] of [
      ["predicateArrow", "#7bd58c"],
      ["predicateSelectedArrow", "#78c6ff"],
      ["predicateDraftArrow", "#78c6ff"],
    ]) {
      const marker = svgNode("marker", {
        id,
        markerWidth: 8,
        markerHeight: 8,
        markerUnits: "userSpaceOnUse",
        refX: 7,
        refY: 3,
        orient: "auto",
      });
      marker.append(svgNode("path", { d: "M0,0 L0,6 L7,3 z", fill: color }));
      definitions.append(marker);
    }
    refs.predicateSvg.append(definitions);

    const graph = predicateGraphData();
    for (const edge of graph.edges) {
      if (!edge.target) continue;
      const source = predicateEndpoint(edge.source.index, "source");
      const target = predicateEndpoint(edge.target.index, "target");
      if (source && target) {
        appendPredicateLine(
          source,
          target,
          edge.predicate,
          "",
          edge.source.index === edge.target.index,
          edge
        );
      }
    }

    const draftSourceIndex = predicateDrag?.sourceIndex ?? predicateDraft?.sourceIndex;
    if (Number.isInteger(draftSourceIndex)) {
      const source = predicateEndpoint(draftSourceIndex, "source");
      let target = predicateDrag?.point || null;
      if (!target && Number.isInteger(predicateDraft?.targetIndex)) {
        target = predicateEndpoint(predicateDraft.targetIndex, "target");
      }
      if (source && target) {
        appendPredicateLine(
          source,
          target,
          predicateDraft?.predicate || "new predicate",
          "draft",
          !predicateDrag && predicateDraft?.sourceIndex === predicateDraft?.targetIndex,
          null
        );
      }
    }
  }

  function schedulePredicateLines() {
    if (predicateLayoutFrame) cancelAnimationFrame(predicateLayoutFrame);
    predicateLayoutFrame = requestAnimationFrame(renderPredicateLines);
  }

  function procedureLabel(node) {
    return node?.procedure?.name || "Unknown procedure";
  }

  function applyPredicateDraft(graph) {
    if (!predicateDraft || idsDirty || !authoritativeResult) {
      showToast("Regenerate exact IDs before adding a predicate connection.", "error");
      return;
    }
    const source = graph.nodes[predicateDraft.sourceIndex];
    const target = graph.nodes[predicateDraft.targetIndex];
    try {
      const result = model.addChecklistRelationship(
        refs.editor.value,
        source.procedure.line,
        predicateDraft.predicate,
        target.slugId
      );
      predicateDraft = null;
      if (!result.added) {
        renderPredicates();
        showToast("That exact predicate connection is already in the Markdown.");
        return;
      }
      refs.editor.value = result.markdown;
      scheduleRender({ preserveAuthoritative: true });
      showToast(`Added ${result.relationship} to the source procedure's Relationships block.`);
    } catch (error) {
      showToast(error.message, "error");
    }
  }

  function removePredicateEdge(edge) {
    const result = model.removeChecklistRelationship(
      refs.editor.value,
      edge.source.procedure.line,
      edge.predicate,
      edge.targetSlugId
    );
    if (!result.removed) {
      showToast("That relationship line is no longer present in the Markdown.", "error");
      return;
    }
    refs.editor.value = result.markdown;
    predicateDraft = null;
    selectedPredicateKey = "";
    scheduleRender({ preserveAuthoritative: true });
    showToast(`Removed ${edge.predicate} from the source procedure.`);
  }

  function renderPredicateInspector(graph) {
    refs.predicateInspector.replaceChildren();
    if (predicateDraft) {
      refs.predicateInspectorShell.open = true;
      const source = graph.nodes[predicateDraft.sourceIndex];
      const target = graph.nodes[predicateDraft.targetIndex];
      refs.predicateInspector.append(
        make("p", "note", "Build a canonical predicate with the four semantic slots, or type a registered extension token."),
        make("div", "predicate-route", `${procedureLabel(source)} → ${procedureLabel(target)}`)
      );
      const form = make("div", "predicate-form");
      const parsedToken = model.parseCanonicalPredicateToken(predicateDraft.predicate) || {};
      predicateDraft.parts = predicateDraft.parts || {
        subjectState: parsedToken.subjectState || "",
        relation: parsedToken.relation || "",
        type: parsedToken.type || "",
        objectState: parsedToken.objectState || "",
      };
      const input = make("input");
      input.id = "predicateNameInput";
      input.type = "text";
      input.maxLength = 128;
      input.autocomplete = "off";
      input.placeholder = "BoolVerifyValidatedStatus";
      input.value = predicateDraft.predicate || "";
      input.setAttribute("list", "predicateSuggestions");
      const save = make("button", "primary-button", "Add to Markdown");
      save.type = "button";
      const selects = {};

      function syncSaveState() {
        save.disabled = !model.PREDICATE_PATTERN.test(predicateDraft.predicate || "");
      }

      function syncTokenFromParts() {
        const parts = predicateDraft.parts;
        const built = model.buildCanonicalPredicateToken(
          parts.subjectState,
          parts.relation,
          parts.type,
          parts.objectState
        );
        if (built) {
          predicateDraft.predicate = built;
          input.value = built;
        }
        syncSaveState();
        schedulePredicateLines();
      }

      function createSlot(labelText, key, options) {
        const label = make("label", "predicate-slot");
        label.append(make("span", "", labelText));
        const select = make("select");
        select.id = `predicate${key[0].toUpperCase()}${key.slice(1)}Select`;
        const placeholder = make("option", "", labelText);
        placeholder.value = "";
        select.append(placeholder);
        for (const item of options) {
          const option = make("option", "", item.label);
          option.value = item.value;
          option.selected = item.value === predicateDraft.parts[key];
          select.append(option);
        }
        select.addEventListener("change", () => {
          predicateDraft.parts[key] = select.value;
          syncTokenFromParts();
        });
        selects[key] = select;
        label.append(select);
        return label;
      }

      const builder = make("div", "predicate-builder-grid");
      builder.append(
        createSlot("Subject", "subjectState", model.PREDICATE_SUBJECT_OPTIONS),
        createSlot("Relation", "relation", model.PREDICATE_RELATION_OPTIONS),
        createSlot("Type", "type", model.PREDICATE_TYPE_OPTIONS),
        createSlot("Object", "objectState", model.PREDICATE_OBJECT_OPTIONS)
      );

      const tokenLabel = make("label", "predicate-token-field");
      tokenLabel.append(make("span", "", "Predicate token"), input);
      input.addEventListener("input", () => {
        predicateDraft.predicate = input.value.trim();
        const parsed = model.parseCanonicalPredicateToken(predicateDraft.predicate);
        for (const key of ["subjectState", "relation", "type", "objectState"]) {
          predicateDraft.parts[key] = parsed?.[key] || "";
          selects[key].value = predicateDraft.parts[key];
        }
        syncSaveState();
        schedulePredicateLines();
      });
      const suggestions = make("datalist");
      suggestions.id = "predicateSuggestions";
      for (const token of [
        "BoolVerifyValidatedStatus",
        "ResultSearchPrefillResult",
        "ResultSearchPrefillComment",
      ]) {
        const option = make("option");
        option.value = token;
        suggestions.append(option);
      }
      const actions = make("div", "predicate-form-actions");
      save.addEventListener("click", () => applyPredicateDraft(graph));
      const cancel = make("button", "secondary-button", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", () => {
        predicateDraft = null;
        renderPredicates();
      });
      actions.append(save, cancel);
      form.append(
        builder,
        make("p", "predicate-builder-note", "Canonical token = Subject + Relation + Type + Object. Custom tokens remain available for registered extensions."),
        tokenLabel,
        suggestions,
        actions
      );
      refs.predicateInspector.append(form);
      syncSaveState();
      window.setTimeout(() => {
        refs.predicateInspectorShell.scrollIntoView({ block: "start" });
      }, 0);
    } else {
      const selected = graph.edges.find((edge) => predicateEdgeKey(edge) === selectedPredicateKey);
      if (selected) {
        refs.predicateInspector.append(
          make("p", "note", "Selected operational relationship"),
          make("div", "predicate-route", `${procedureLabel(selected.source)} → ${selected.target ? procedureLabel(selected.target) : selected.targetSlugId}`),
          make("code", "predicate-selected-token", selected.predicate)
        );
      } else {
        refs.predicateInspector.append(
          make("p", "note", "Drag a green connector onto a target procedure. Select an existing arrow to emphasize and inspect it.")
        );
      }
    }

    refs.predicateInspector.append(make("h4", "", `Operational relationships · ${graph.edges.length}`));
    const list = make("div", "predicate-edge-list");
    if (!graph.edges.length) {
      list.append(make("p", "note", "No operational predicate relationships are present yet."));
    }
    for (const edge of graph.edges) {
      const key = predicateEdgeKey(edge);
      const item = make("div", `predicate-edge-item${key === selectedPredicateKey ? " selected" : ""}`);
      item.tabIndex = 0;
      item.setAttribute("role", "button");
      item.addEventListener("click", () => selectPredicateEdge(key));
      item.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectPredicateEdge(key);
        }
      });
      const copy = make("div");
      copy.append(
        make("strong", "", edge.predicate),
        make("small", "", `${procedureLabel(edge.source)} → ${edge.target ? procedureLabel(edge.target) : edge.targetSlugId}`)
      );
      const remove = make("button", "", "Remove");
      remove.type = "button";
      remove.title = "Remove this relationship bullet from the Markdown source";
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        removePredicateEdge(edge);
      });
      item.append(copy, remove);
      list.append(item);
    }
    refs.predicateInspector.append(list);
    if (graph.lineage.length) {
      refs.predicateInspector.append(
        make(
          "p",
          "predicate-lineage-summary",
          `${graph.lineage.length} lineage relationship${graph.lineage.length === 1 ? " is" : "s are"} retained in Markdown but hidden from the operational canvas.`
        )
      );
    }
  }

  function renderPredicates() {
    const graph = predicateGraphData();
    const selectedEdge = graph.edges.find((edge) => predicateEdgeKey(edge) === selectedPredicateKey);
    refs.predicateCount.textContent = String(graph.edges.length);
    const idsReady = !idsDirty && Boolean(authoritativeResult);
    refs.predicateNotice.className = `predicate-notice${idsReady ? " ready" : ""}`;
    refs.predicateNotice.textContent = idsReady
      ? "Exact IDs are current. Drag from any green connector to a target procedure; self-relationships are supported."
      : "The boxes are available for review, but new connections need exact current Slug IDs. Use Regenerate IDs above first.";

    refs.predicateNodes.replaceChildren();
    for (const section of parseResult.sections) {
      const sectionNodes = graph.nodes.filter((node) => node.procedure.section === section.name);
      if (!sectionNodes.length) continue;
      const lane = make("section", "predicate-lane");
      const heading = make("div", "predicate-lane-header");
      heading.append(
        make("strong", "", section.name),
        make("span", "", `${sectionNodes.length} procedure${sectionNodes.length === 1 ? "" : "s"}`)
      );
      const nodeGrid = make("div", "predicate-lane-nodes");
      for (const node of sectionNodes) {
        const selectedClasses = [
          selectedEdge?.source.index === node.index ? "relationship-selected-source" : "",
          selectedEdge?.target?.index === node.index ? "relationship-selected-target" : "",
        ].filter(Boolean).join(" ");
        const card = make("article", `predicate-node${selectedClasses ? ` ${selectedClasses}` : ""}`);
        card.dataset.predicateNodeIndex = String(node.index);
        card.append(
          make("strong", "", node.procedure.name),
          make("small", "", node.procedure.fields.Action || "No action"),
          make("code", "", node.slugId || `line ${node.procedure.line}`)
        );
        const connector = make("button", "predicate-connector", "→");
        connector.type = "button";
        connector.disabled = !idsReady;
        connector.dataset.predicateConnector = String(node.index);
        connector.setAttribute("aria-label", `Start a predicate connection from ${node.procedure.name}`);
        connector.title = idsReady
          ? "Drag to another procedure to create a predicate relationship"
          : "Regenerate exact IDs before creating relationships";
        card.append(connector);
        nodeGrid.append(card);
      }
      lane.append(heading, nodeGrid);
      refs.predicateNodes.append(lane);
    }
    if (!graph.nodes.length) {
      refs.predicateNodes.append(make("div", "empty-preview", "Add procedures to the Markdown to build a predicate graph."));
    }
    renderPredicateInspector(graph);
    schedulePredicateLines();
  }

  function renderProblems() {
    refs.problemList.replaceChildren();
    refs.problemCount.textContent = String(parseResult.findings.length);
    if (!parseResult.findings.length) {
      refs.problemList.append(
        make(
          "div",
          "problem-empty",
          idsDirty
            ? "The browser structure check found no problems. Regenerate IDs to run the authoritative C++ parser and formatter."
            : "The browser structure check and authoritative C++ formatter agree. Slug IDs are current."
        )
      );
      return;
    }

    for (const finding of parseResult.findings) {
      const item = make("button", `problem-item ${finding.severity}`);
      item.type = "button";
      item.addEventListener("click", () => selectLine(finding.line));
      const icon = make("span", "problem-icon", finding.severity === "error" ? "!" : "△");
      const copy = make("span", "");
      copy.append(make("strong", "", finding.message), make("small", "", finding.code));
      item.append(icon, copy, make("span", "problem-line", `Ln ${finding.line}`));
      refs.problemList.append(item);
    }
  }

  function renderValidationState() {
    refs.validationBadge.className = "validation-badge";
    if (parseResult.counts.error) {
      refs.validationBadge.classList.add("error");
      refs.validationBadge.textContent = `${parseResult.counts.error} error${parseResult.counts.error === 1 ? "" : "s"}`;
    } else if (!idsDirty && authoritativeResult) {
      refs.validationBadge.classList.add("valid");
      refs.validationBadge.textContent = `IDs current · ${authoritativeResult.rows.length} exact Slug IDs`;
    } else if (parseResult.counts.warning) {
      refs.validationBadge.classList.add("warning");
      refs.validationBadge.textContent = `${parseResult.counts.warning} warning${parseResult.counts.warning === 1 ? "" : "s"}`;
    } else {
      refs.validationBadge.classList.add("valid");
      refs.validationBadge.textContent = "Structure valid · IDs need regeneration";
    }

    const statusText = parseResult.valid
      ? `${parseResult.stats.procedures} procedures · ${idsDirty ? "IDs changed since formatting" : "exact IDs current"}`
      : `${parseResult.counts.error} errors block server import`;
    refs.footerSummary.textContent = statusText;

    refs.verifyIdsButton.classList.toggle("needs-action", idsDirty);
    refs.verifyIdsButton.classList.toggle("ids-current", !idsDirty && Boolean(authoritativeResult));
    if (isRegenerating) {
      refs.verifyIdsButton.disabled = true;
      refs.verifyIdsButton.textContent = "Regenerating...";
      refs.verifyIdsButton.title = "The authoritative parser is formatting this draft and calculating exact Slug IDs.";
    } else if (!parseResult.valid) {
      refs.verifyIdsButton.disabled = true;
      refs.verifyIdsButton.textContent = "Fix lint to regenerate";
      refs.verifyIdsButton.title = "Fix the structural errors, then regenerate the Slug IDs for rows changed since the last formatting pass.";
    } else if (idsDirty) {
      refs.verifyIdsButton.disabled = false;
      refs.verifyIdsButton.textContent = "Regenerate IDs";
      refs.verifyIdsButton.title = "Regenerate the Slug IDs for rows changed since the last formatting pass.";
    } else {
      refs.verifyIdsButton.disabled = true;
      refs.verifyIdsButton.textContent = "IDs current";
      refs.verifyIdsButton.title = "Every authored row has an exact server-equivalent Slug ID from the latest formatting pass.";
    }
    refs.sendToAssistantButton.disabled = !parseResult.valid || !tokenIsValid();
  }

  function renderAll() {
    renderSyntaxHighlight();
    parseResult = model.parseChecklistMarkdown(refs.editor.value);
    refs.editorMetrics.textContent = `${parseResult.stats.lines} lines · ${parseResult.stats.characters} chars`;
    updateLineNumbers();
    updateCursorPosition();
    renderSummary();
    renderStructure();
    renderPredicates();
    renderProblems();
    renderValidationState();
  }

  function activatePanel(name) {
    const supportedPanels = new Set(["structure", "predicates", "problems", "syntax", "plans"]);
    if (!supportedPanels.has(name)) name = "structure";
    activePanelName = name;
    document.querySelectorAll("[data-panel]").forEach((panel) => {
      panel.classList.toggle("active", panel.dataset.panel === name);
    });
    document.querySelectorAll(".preview-tab").forEach((tab) => {
      const active = tab.dataset.panelTarget === name;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    });
    const authorNav = document.querySelector('.chax-nav a[href="authoring.html"]');
    const planNav = document.querySelector('.chax-nav [data-panel-target="plans"]');
    authorNav?.classList.toggle("active", name !== "plans");
    planNav?.classList.toggle("active", name === "plans");
    if (name === "predicates") schedulePredicateLines();
  }

  function replaceDraft(markdown, message) {
    refs.editor.value = String(markdown || "").replace(/\r\n?/g, "\n");
    refs.editor.setSelectionRange(0, 0);
    refs.editor.scrollTop = 0;
    scheduleRender();
    if (message) showToast(message);
  }

  function newDraft() {
    const starter = refs.starterSelect.value;
    if (refs.editor.value.trim() && !window.confirm("Replace the current local draft with this starter?")) return;
    replaceDraft(model.starterMarkdown(starter), "New local draft created.");
  }

  async function readFile(file) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast("That file is larger than the 2 MB authoring prototype limit.", "error");
      return;
    }
    try {
      replaceDraft(await file.text(), `Opened ${file.name} locally.`);
    } catch (error) {
      showToast(`Could not read the file: ${error.message}`, "error");
    }
  }

  function downloadMarkdown() {
    const blob = new Blob([refs.editor.value], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeFileName(parseResult?.checklist)}.md`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("Markdown downloaded from this browser.");
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(refs.editor.value);
      showToast("Markdown copied.");
    } catch {
      refs.editor.focus();
      refs.editor.select();
      document.execCommand("copy");
      showToast("Markdown copied.");
    }
  }

  async function responseJson(response) {
    const text = await response.text();
    let payload = {};
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(text || `HTTP ${response.status}`);
    }
    if (!response.ok || payload.ok === false) {
      throw new Error(payload.error?.message || payload.message || `HTTP ${response.status}`);
    }
    return payload;
  }

  async function verifyExactIds(options) {
    if (!parseResult?.valid) {
      activatePanel("problems");
      throw new Error("Fix structural errors before calculating IDs.");
    }
    const sourceMarkdown = refs.editor.value;
    isRegenerating = true;
    renderValidationState();
    try {
      const params = new URLSearchParams({ instance_principal: TEMPLATE_PRINCIPAL });
      const response = await fetch(`/api/v1/authoring/inspect?${params.toString()}`, {
        method: "POST",
        headers: { "Content-Type": "text/markdown; charset=utf-8" },
        body: sourceMarkdown,
      });
      const payload = await responseJson(response);
      if (refs.editor.value !== sourceMarkdown) {
        throw new Error("The draft changed while IDs were being regenerated. Your typing was preserved; regenerate again when ready.");
      }
      if (!payload.data || typeof payload.data.markdown !== "string") {
        throw new Error("The authoritative formatter did not return canonical Markdown.");
      }
      const selectionStart = refs.editor.selectionStart;
      const selectionEnd = refs.editor.selectionEnd;
      const scrollTop = refs.editor.scrollTop;
      refs.editor.value = payload.data.markdown.replace(/\r\n?/g, "\n");
      authoritativeResult = payload.data;
      idsDirty = false;
      refs.editor.setSelectionRange(
        Math.min(selectionStart, refs.editor.value.length),
        Math.min(selectionEnd, refs.editor.value.length)
      );
      refs.editor.scrollTop = scrollTop;
      renderAll();
      scheduleLocalSave();
      if (!options?.quiet) {
        showToast(
          `Formatted ${authoritativeResult.rows.length} rows with exact Slug IDs. The server did not save or import the draft.`
        );
      }
      return authoritativeResult;
    } finally {
      isRegenerating = false;
      renderValidationState();
    }
  }

  function base64Url(bytes) {
    return btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }

  async function startLogin() {
    if (!window.location.protocol.startsWith("http")) {
      showToast("Sign-in requires the hosted or local HTTP application.", "error");
      return;
    }
    const verifierBytes = new Uint8Array(32);
    crypto.getRandomValues(verifierBytes);
    const verifier = base64Url(verifierBytes);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const challenge = base64Url(new Uint8Array(digest));
    const state = base64Url(crypto.getRandomValues(new Uint8Array(18)));
    const redirectUri = new URL("oauth_callback.html", window.location.href).toString();
    const pkce = {
      verifier,
      state,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      redirectUri,
      baseUrl: window.location.origin,
      returnTo: new URL("authoring.html", window.location.href).pathname,
    };
    sessionStorage.setItem(PKCE_KEY, JSON.stringify(pkce));
    const params = new URLSearchParams({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: redirectUri,
      scope: "checklist:read checklist:write",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    window.location.href = `${window.location.origin}/oauth/authorize?${params.toString()}`;
  }

  async function refreshAccount() {
    const signedIn = tokenIsValid();
    refs.signInButton.classList.toggle("hidden", signedIn);
    refs.signOutButton.classList.toggle("hidden", !signedIn);
    refs.modeBadge.textContent = signedIn ? "Signed-in prototype" : "Local draft";
    refs.serverChecklistSelect.disabled = !signedIn;
    refs.loadServerButton.disabled = !signedIn;
    refs.sendToAssistantButton.disabled = !signedIn || !parseResult?.valid;

    if (!signedIn) {
      refs.serverChecklistSelect.replaceChildren(new Option("Sign in to load from this server", ""));
      return;
    }

    try {
      const headers = { Authorization: `Bearer ${authState.access_token}` };
      const [mePayload, checklistPayload] = await Promise.all([
        fetch("/api/v1/me", { headers }).then(responseJson),
        fetch("/api/v1/checklists", { headers }).then(responseJson),
      ]);
      const entity = mePayload.data?.entity || {};
      authState.entity_id = entity.entity_id || authState.entity_id || "";
      sessionStorage.setItem(TOKEN_KEY, JSON.stringify(authState));
      refs.modeBadge.textContent = entity.entity_id
        ? `Entity ${entity.entity_id.slice(0, 6)}...`
        : "Signed-in prototype";
      const names = checklistPayload.data?.checklists || [];
      refs.serverChecklistSelect.replaceChildren(new Option("Choose a server checklist", ""));
      for (const name of names) refs.serverChecklistSelect.append(new Option(name, name));
    } catch (error) {
      showToast(`Could not load the signed-in catalog: ${error.message}`, "error");
    }
  }

  function signOut() {
    authState = null;
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(PKCE_KEY);
    refreshAccount();
    showToast("Signed out. The local draft remains in this browser.");
  }

  async function loadServerChecklist() {
    const name = refs.serverChecklistSelect.value;
    if (!name || !tokenIsValid()) return;
    refs.loadServerButton.disabled = true;
    refs.loadServerButton.textContent = "Loading...";
    try {
      const response = await fetch(`/api/v1/export/markdown/${encodeURIComponent(name)}`, {
        headers: { Authorization: `Bearer ${authState.access_token}` },
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || `HTTP ${response.status}`);
      }
      replaceDraft(await response.text(), `Loaded ${name} from the current server catalog.`);
    } catch (error) {
      showToast(`Could not load the checklist: ${error.message}`, "error");
    } finally {
      refs.loadServerButton.disabled = false;
      refs.loadServerButton.textContent = "Load";
    }
  }

  async function sendToAssistant() {
    if (!tokenIsValid()) {
      await startLogin();
      return;
    }
    if (!parseResult?.valid) {
      activatePanel("problems");
      return;
    }
    if (!window.confirm("Import this Markdown into the current experimental server's template instance?")) return;

    refs.sendToAssistantButton.disabled = true;
    refs.sendToAssistantButton.textContent = "Importing...";
    try {
      await verifyExactIds({ quiet: true });
      const params = new URLSearchParams({
        checklist: parseResult.checklist,
        instance_principal: TEMPLATE_PRINCIPAL,
      });
      const response = await fetch(`/api/v1/import/markdown?${params.toString()}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${authState.access_token}`,
          "Content-Type": "text/markdown; charset=utf-8",
        },
        body: refs.editor.value,
      });
      const payload = await responseJson(response);
      const data = payload.data || {};
      const runnerParams = new URLSearchParams({
        checklist_id: data.checklist || parseResult.checklist,
        instance_id: data.instance_id || authoritativeResult.instance_id,
      });
      refs.openRunnerLink.href = `checklist_assistant.html?${runnerParams.toString()}`;
      refs.openRunnerLink.classList.remove("hidden");
      await refreshAccount();
      showToast(`Imported ${data.imported || parseResult.stats.procedures} procedures. Open the runner when ready.`);
    } catch (error) {
      showToast(`Checklist import failed: ${error.message}`, "error");
    } finally {
      refs.sendToAssistantButton.textContent = "Send to Checklist Assistant";
      refs.sendToAssistantButton.disabled = !parseResult?.valid || !tokenIsValid();
    }
  }

  function predicateTargetAt(clientX, clientY) {
    const element = document.elementFromPoint(clientX, clientY);
    const card = element?.closest?.("[data-predicate-node-index]");
    if (!card || !refs.predicateNodes.contains(card)) return null;
    const index = Number(card.dataset.predicateNodeIndex);
    return Number.isInteger(index) ? { card, index } : null;
  }

  function clearPredicateTargetHighlight() {
    refs.predicateNodes
      .querySelectorAll(".connection-target")
      .forEach((node) => node.classList.remove("connection-target"));
  }

  function beginPredicateDrag(event) {
    const connector = event.target.closest("[data-predicate-connector]");
    if (!connector || connector.disabled) return;
    event.preventDefault();
    const sourceIndex = Number(connector.dataset.predicateConnector);
    if (!Number.isInteger(sourceIndex)) return;
    const canvasRect = refs.predicateCanvas.getBoundingClientRect();
    predicateDraft = null;
    predicateDrag = {
      pointerId: event.pointerId,
      sourceIndex,
      point: { x: event.clientX - canvasRect.left, y: event.clientY - canvasRect.top },
    };
    try {
      connector.setPointerCapture?.(event.pointerId);
    } catch {
      // Synthetic browser tests and older engines may not expose an active pointer capture.
    }
    schedulePredicateLines();
  }

  function movePredicateDrag(event) {
    if (!predicateDrag || event.pointerId !== predicateDrag.pointerId) return;
    const canvasRect = refs.predicateCanvas.getBoundingClientRect();
    predicateDrag.point = {
      x: event.clientX - canvasRect.left,
      y: event.clientY - canvasRect.top,
    };
    clearPredicateTargetHighlight();
    predicateTargetAt(event.clientX, event.clientY)?.card.classList.add("connection-target");
    schedulePredicateLines();
  }

  function finishPredicateDrag(event) {
    if (!predicateDrag || event.pointerId !== predicateDrag.pointerId) return;
    const sourceIndex = predicateDrag.sourceIndex;
    const target = event.type === "pointercancel"
      ? null
      : predicateTargetAt(event.clientX, event.clientY);
    predicateDrag = null;
    clearPredicateTargetHighlight();
    if (target) {
      selectedPredicateKey = "";
      predicateDraft = {
        sourceIndex,
        targetIndex: target.index,
        predicate: "",
        parts: { subjectState: "", relation: "", type: "", objectState: "" },
      };
    }
    renderPredicates();
  }

  function bindEvents() {
    refs.editor.addEventListener("input", () => scheduleRender());
    refs.editor.addEventListener("scroll", () => {
      refs.lineNumbers.scrollTop = refs.editor.scrollTop;
      refs.markdownHighlight.scrollTop = refs.editor.scrollTop;
      refs.markdownHighlight.scrollLeft = refs.editor.scrollLeft;
    });
    for (const eventName of ["click", "keyup", "select"]) {
      refs.editor.addEventListener(eventName, updateCursorPosition);
    }
    refs.editor.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      event.preventDefault();
      const start = refs.editor.selectionStart;
      const end = refs.editor.selectionEnd;
      refs.editor.setRangeText("  ", start, end, "end");
      scheduleRender();
    });

    refs.newDraftButton.addEventListener("click", newDraft);
    refs.fileInput.addEventListener("change", () => {
      readFile(refs.fileInput.files?.[0]);
      refs.fileInput.value = "";
    });
    refs.downloadButton.addEventListener("click", downloadMarkdown);
    refs.copyButton.addEventListener("click", copyMarkdown);
    refs.verifyIdsButton.addEventListener("click", () => {
      verifyExactIds().catch((error) => showToast(error.message, "error"));
    });
    refs.signInButton.addEventListener("click", startLogin);
    refs.planSignInButton.addEventListener("click", startLogin);
    refs.signOutButton.addEventListener("click", signOut);
    refs.loadServerButton.addEventListener("click", loadServerChecklist);
    refs.serverChecklistSelect.addEventListener("change", () => {
      refs.loadServerButton.disabled = !refs.serverChecklistSelect.value;
    });
    refs.sendToAssistantButton.addEventListener("click", sendToAssistant);
    refs.predicateNodes.addEventListener("pointerdown", beginPredicateDrag);
    window.addEventListener("pointermove", movePredicateDrag);
    window.addEventListener("pointerup", finishPredicateDrag);
    window.addEventListener("pointercancel", finishPredicateDrag);
    window.addEventListener("resize", schedulePredicateLines);

    document.querySelectorAll("[data-panel-target]").forEach((control) => {
      control.addEventListener("click", () => activatePanel(control.dataset.panelTarget));
    });
    window.addEventListener("hashchange", () => {
      const requested = window.location.hash.slice(1);
      if (requested) activatePanel(requested);
    });

    for (const eventName of ["dragenter", "dragover"]) {
      refs.editorDropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        refs.editorDropZone.classList.add("dragging");
      });
    }
    for (const eventName of ["dragleave", "drop"]) {
      refs.editorDropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        refs.editorDropZone.classList.remove("dragging");
      });
    }
    refs.editorDropZone.addEventListener("drop", (event) => {
      readFile(event.dataTransfer?.files?.[0]);
    });
  }

  function init() {
    Object.assign(refs, {
      copyButton: byId("copyButton"),
      cursorPosition: byId("cursorPosition"),
      downloadButton: byId("downloadButton"),
      editor: byId("markdownEditor"),
      editorDropZone: byId("editorDropZone"),
      editorMetrics: byId("editorMetrics"),
      markdownHighlight: byId("markdownHighlight"),
      fileInput: byId("fileInput"),
      footerSummary: byId("footerSummary"),
      lineNumbers: byId("lineNumbers"),
      loadServerButton: byId("loadServerButton"),
      modeBadge: byId("modeBadge"),
      newDraftButton: byId("newDraftButton"),
      openRunnerLink: byId("openRunnerLink"),
      planSignInButton: byId("planSignInButton"),
      predicateCanvas: byId("predicateCanvas"),
      predicateCount: byId("predicateCount"),
      predicateInspector: byId("predicateInspector"),
      predicateInspectorShell: byId("predicateInspectorShell"),
      predicateNodes: byId("predicateNodes"),
      predicateNotice: byId("predicateNotice"),
      predicateSvg: byId("predicateSvg"),
      problemCount: byId("problemCount"),
      problemList: byId("problemList"),
      saveIndicator: byId("saveIndicator"),
      saveState: byId("saveState"),
      sendToAssistantButton: byId("sendToAssistantButton"),
      serverChecklistSelect: byId("serverChecklistSelect"),
      signInButton: byId("signInButton"),
      signOutButton: byId("signOutButton"),
      starterSelect: byId("starterSelect"),
      structureTree: byId("structureTree"),
      summaryStrip: byId("summaryStrip"),
      toast: byId("toast"),
      validationBadge: byId("validationBadge"),
      verifyIdsButton: byId("verifyIdsButton"),
    });
    refs.editor.value = loadInitialDraft();
    bindEvents();
    renderAll();
    if (window.location.hash) activatePanel(window.location.hash.slice(1));
    refreshAccount();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
