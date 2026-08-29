(function () {
  "use strict";

  var core = window.ChaxEmbedded;
  var SOURCE_ADDRESS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  var TARGET_ADDRESS = "FEDCBA9876543210GHJKMNPQRSTVWXYZ";
  var addressOrder = [SOURCE_ADDRESS, TARGET_ADDRESS];
  var relationships = [
    {
      subject_address_id: SOURCE_ADDRESS,
      predicate: "passPropagateValidatedPass",
      target_address_id: TARGET_ADDRESS
    },
    {
      subject_address_id: SOURCE_ADDRESS,
      predicate: "otherPropagateValidatedOther",
      target_address_id: TARGET_ADDRESS
    },
    {
      subject_address_id: SOURCE_ADDRESS,
      predicate: "failPropagateValidatedFail",
      target_address_id: TARGET_ADDRESS
    }
  ];
  var profileCopy = {
    "sensor-link": {
      description: "The node sends only a local channel and sample. A provisioned bridge is the CHAX compatibility boundary.",
      device: "E0 sensor link",
      detail: "raw channel + sample",
      outputKind: "local frame"
    },
    "jsonl-emitter": {
      description: "The node emits address_id plus result. The aggregator retrieves immutable Spec, classifies the observation, and evaluates relationships.",
      device: "E1 addressed emitter",
      detail: "address + result JSONL",
      outputKind: "addressed result JSONL"
    },
    "predicate-micro": {
      description: "The node carries a compact provisioned comparison policy, emits status, and executes one fixed PropagateValidated relationship sweep.",
      device: "E2 micro",
      detail: "classifies + evaluates",
      outputKind: "source + target JSONL"
    }
  };
  var elements = {};
  var state = {};
  var canonicalLog = [];
  var automaticTimer = null;
  var automaticValues = [3, 5.6, 8, 5.6];
  var automaticIndex = 0;

  function findElements() {
    [
      "profile", "profile-description", "sensor-slider", "sensor-value",
      "source-status", "track-marker", "emit", "auto", "event-count",
      "device-stage", "device-detail", "boundary-name", "target-status-text",
      "andon-lamp", "node-output-kind", "node-output", "execution-site",
      "canonical-output", "source-result", "source-table-status",
      "target-result", "target-table-status", "target-origin",
      "classification-site", "classification-detail", "relationship-site",
      "source-origin", "download", "reset"
    ].forEach(function (id) {
      elements[id] = document.getElementById(id);
    });
  }

  function statusClass(status) {
    return "status-" + status.toLowerCase();
  }

  function setStatus(element, status) {
    element.textContent = status;
    element.className = element.classList.contains("andon-lamp")
      ? "andon-lamp " + statusClass(status)
      : "status-chip " + statusClass(status);
  }

  function currentConfig() {
    return {
      profile: elements.profile.value,
      value: Number(elements["sensor-slider"].value),
      passMax: 4,
      failMin: 7,
      decimals: 2,
      unit: "unit",
      sourceAddressId: SOURCE_ADDRESS,
      channel: "sensor-0",
      comment: "Synthetic threshold observation",
      relationships: relationships
    };
  }

  function updateSliderPresentation() {
    var value = Number(elements["sensor-slider"].value);
    var status = core.classifyHigh(value, 4, 7);
    elements["sensor-value"].textContent = value.toFixed(2);
    elements["track-marker"].style.setProperty("--position", (value * 10) + "%");
    setStatus(elements["source-status"], status);
  }

  function updateProfilePresentation() {
    var copy = profileCopy[elements.profile.value];
    elements["profile-description"].textContent = copy.description;
    elements["device-stage"].textContent = copy.device;
    elements["device-detail"].textContent = copy.detail;
    elements["node-output-kind"].textContent = copy.outputKind;
  }

  function updateStateTable(result) {
    var source = state[SOURCE_ADDRESS];
    var target = state[TARGET_ADDRESS];
    if (source) {
      elements["source-result"].textContent = source.result || "-";
      setStatus(elements["source-table-status"], source.status);
    }
    if (target) {
      elements["target-result"].textContent = target.result || "-";
      setStatus(elements["target-table-status"], target.status);
      elements["target-status-text"].textContent = target.status;
      setStatus(elements["andon-lamp"], target.status);
      elements["andon-lamp"].setAttribute(
        "aria-label", "Line condition is " + target.status);
    }
    elements["source-origin"].textContent = result.classificationSite;
    elements["target-origin"].textContent = result.relationshipSite;
  }

  function emitObservation() {
    var result = core.simulateObservation(currentConfig());
    var copy = profileCopy[elements.profile.value];
    core.applyUpdates(state, result.canonicalUpdates);
    canonicalLog = canonicalLog.concat(result.canonicalUpdates).slice(-24);

    updateSliderPresentation();
    elements["boundary-name"].textContent = result.boundary;
    elements["classification-site"].textContent = result.classificationSite;
    elements["classification-detail"].textContent = result.classificationDetail;
    elements["relationship-site"].textContent = result.relationshipSite;
    elements["execution-site"].textContent = result.relationshipSite;
    elements["node-output-kind"].textContent = copy.outputKind;
    elements["node-output"].textContent = result.nodeOutput;
    elements["canonical-output"].textContent = core.encodeJsonl(canonicalLog);
    elements["event-count"].textContent = canonicalLog.length +
      (canonicalLog.length === 1 ? " update" : " updates");
    updateStateTable(result);
  }

  function setSample(value) {
    elements["sensor-slider"].value = String(value);
    updateSliderPresentation();
    emitObservation();
  }

  function stopAutomatic() {
    if (automaticTimer !== null) {
      window.clearInterval(automaticTimer);
      automaticTimer = null;
    }
    elements.auto.textContent = "Start automatic samples";
    elements.auto.setAttribute("aria-pressed", "false");
  }

  function toggleAutomatic() {
    if (automaticTimer !== null) {
      stopAutomatic();
      return;
    }
    elements.auto.textContent = "Stop automatic samples";
    elements.auto.setAttribute("aria-pressed", "true");
    automaticTimer = window.setInterval(function () {
      setSample(automaticValues[automaticIndex % automaticValues.length]);
      automaticIndex += 1;
    }, 1100);
  }

  function downloadSnapshot() {
    var body = core.encodeSnapshot(state, addressOrder);
    var blob = new Blob([body], { type: "application/x-ndjson;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = "chax-embedded-minimal-snapshot.jsonl";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 0);
  }

  function reset() {
    stopAutomatic();
    state = {};
    canonicalLog = [];
    automaticIndex = 0;
    elements["sensor-slider"].value = "3";
    elements["canonical-output"].textContent = "";
    elements["event-count"].textContent = "0 updates";
    emitObservation();
  }

  function bindEvents() {
    elements["sensor-slider"].addEventListener("input", updateSliderPresentation);
    elements["sensor-slider"].addEventListener("change", emitObservation);
    elements.profile.addEventListener("change", function () {
      updateProfilePresentation();
      emitObservation();
    });
    elements.emit.addEventListener("click", emitObservation);
    elements.auto.addEventListener("click", toggleAutomatic);
    elements.download.addEventListener("click", downloadSnapshot);
    elements.reset.addEventListener("click", reset);
    document.querySelectorAll("[data-value]").forEach(function (button) {
      button.addEventListener("click", function () {
        setSample(button.getAttribute("data-value"));
      });
    });
  }

  findElements();
  bindEvents();
  updateProfilePresentation();
  updateSliderPresentation();
  emitObservation();
})();
