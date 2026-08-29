(function (factory) {
  if (typeof module !== "undefined" && module.exports) {
    module.exports = factory();
  } else {
    window.ChaxEmbedded = factory();
  }
})(function () {
  "use strict";

  var ADDRESS_RE = /^[0-9A-HJKMNP-TV-Z]{32}$/;
  var STATUS = Object.freeze({
    PASS: "Pass",
    FAIL: "Fail",
    NA: "NA",
    OTHER: "Other"
  });
  var PROFILE = Object.freeze({
    SENSOR_LINK: "sensor-link",
    JSONL_EMITTER: "jsonl-emitter",
    PREDICATE_MICRO: "predicate-micro"
  });
  var VALID_STATUS = Object.freeze({
    Pass: true,
    Fail: true,
    NA: true,
    Other: true
  });

  function isValidAddressId(value) {
    return typeof value === "string" && ADDRESS_RE.test(value);
  }

  function classifyHigh(value, passMax, failMin) {
    var sample = Number(value);
    var pass = Number(passMax);
    var fail = Number(failMin);
    if (!Number.isFinite(sample) || !Number.isFinite(pass) ||
        !Number.isFinite(fail) || pass >= fail) {
      return STATUS.NA;
    }
    if (sample <= pass) return STATUS.PASS;
    if (sample < fail) return STATUS.OTHER;
    return STATUS.FAIL;
  }

  function parseValidatedPropagation(predicate) {
    var match = /^(pass|fail|other|na)PropagateValidated(Pass|Fail|Other|Na)$/
      .exec(predicate || "");
    var subjectMap = {
      pass: STATUS.PASS,
      fail: STATUS.FAIL,
      other: STATUS.OTHER,
      na: STATUS.NA
    };
    var targetMap = {
      Pass: STATUS.PASS,
      Fail: STATUS.FAIL,
      Other: STATUS.OTHER,
      Na: STATUS.NA
    };
    if (!match) return null;
    return {
      subjectStatus: subjectMap[match[1]],
      targetStatus: targetMap[match[2]]
    };
  }

  function createUpdate(addressId, fields) {
    var update;
    if (!isValidAddressId(addressId)) {
      throw new Error("address_id must be 32-character Crockford Base32");
    }
    update = { address_id: addressId };
    ["result", "status", "comment"].forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(fields, field)) {
        if (field === "status" && !VALID_STATUS[fields[field]]) {
          throw new Error("status must be Pass, Fail, NA, or Other");
        }
        update[field] = String(fields[field]);
      }
    });
    return update;
  }

  function encodeJsonl(updates) {
    return updates.map(function (update) {
      return JSON.stringify(update);
    }).join("\n") + (updates.length ? "\n" : "");
  }

  function applyValidatedRelationships(sourceUpdate, relationships) {
    var updates = [];
    relationships.forEach(function (relationship) {
      var parsed;
      if (relationship.subject_address_id !== sourceUpdate.address_id) return;
      parsed = parseValidatedPropagation(relationship.predicate);
      if (!parsed || parsed.subjectStatus !== sourceUpdate.status) return;
      updates.push(createUpdate(relationship.target_address_id, {
        status: parsed.targetStatus
      }));
    });
    return updates;
  }

  function simulateObservation(config) {
    var profile = config.profile;
    var value = Number(config.value);
    var status = classifyHigh(value, config.passMax, config.failMin);
    var result = Number.isFinite(value)
      ? value.toFixed(config.decimals == null ? 2 : config.decimals) +
        " " + (config.unit || "unit")
      : "unavailable";
    var classifiedSourceUpdate = createUpdate(config.sourceAddressId, {
      result: result,
      status: status,
      comment: config.comment || "Synthetic threshold observation"
    });
    var addressedObservation = createUpdate(config.sourceAddressId, {
      result: result,
      comment: config.comment || "Synthetic threshold observation"
    });
    var sourceStatusUpdate = createUpdate(config.sourceAddressId, {
      status: status
    });
    var propagated = applyValidatedRelationships(
      classifiedSourceUpdate, config.relationships || []);
    var canonicalUpdates;
    var nodeOutput;
    var boundary;
    var classificationSite;
    var classificationDetail;
    var relationshipSite;

    if (profile === PROFILE.SENSOR_LINK) {
      nodeOutput = "channel=" + (config.channel || "sensor-0") +
        ";sample=" + (Number.isFinite(value) ? value : "NA");
      canonicalUpdates = [classifiedSourceUpdate].concat(propagated);
      boundary = "Provisioned bridge";
      classificationSite = "Provisioned bridge";
      classificationDetail =
        "The bridge maps the local channel to address_id and applies its provisioned policy.";
      relationshipSite = "Bridge or aggregator";
    } else if (profile === PROFILE.JSONL_EMITTER) {
      nodeOutput = encodeJsonl([addressedObservation]);
      canonicalUpdates = [addressedObservation, sourceStatusUpdate]
        .concat(propagated);
      boundary = "Embedded addressed emitter";
      classificationSite = "Aggregator";
      classificationDetail =
        "The aggregator looks up immutable Spec by address_id, then writes canonical status.";
      relationshipSite = "Aggregator";
    } else if (profile === PROFILE.PREDICATE_MICRO) {
      canonicalUpdates = [classifiedSourceUpdate].concat(propagated);
      nodeOutput = encodeJsonl(canonicalUpdates);
      boundary = "Embedded classified emitter";
      classificationSite = "E2 compact provisioned rule";
      classificationDetail =
        "Provisioning reduced the procedure policy to fixed thresholds stored near the sensor.";
      relationshipSite = "E2 one-sweep evaluator";
    } else {
      throw new Error("Unknown deployment profile");
    }

    return {
      status: status,
      result: result,
      nodeOutput: nodeOutput,
      boundary: boundary,
      classificationSite: classificationSite,
      classificationDetail: classificationDetail,
      relationshipSite: relationshipSite,
      canonicalUpdates: canonicalUpdates,
      canonicalJsonl: encodeJsonl(canonicalUpdates)
    };
  }

  function applyUpdates(stateByAddress, updates) {
    updates.forEach(function (update) {
      var previous = stateByAddress[update.address_id] || {
        address_id: update.address_id,
        result: "",
        status: STATUS.NA,
        comment: ""
      };
      stateByAddress[update.address_id] = Object.assign({}, previous, update);
    });
    return stateByAddress;
  }

  function encodeSnapshot(stateByAddress, addressOrder) {
    var addresses = addressOrder || Object.keys(stateByAddress).sort();
    var rows = addresses.map(function (addressId) {
      var state = stateByAddress[addressId] || {
        address_id: addressId,
        result: "",
        status: STATUS.NA,
        comment: ""
      };
      return createUpdate(addressId, {
        result: state.result || "",
        status: state.status || STATUS.NA,
        comment: state.comment || ""
      });
    });
    return encodeJsonl(rows);
  }

  return {
    STATUS: STATUS,
    PROFILE: PROFILE,
    isValidAddressId: isValidAddressId,
    classifyHigh: classifyHigh,
    parseValidatedPropagation: parseValidatedPropagation,
    createUpdate: createUpdate,
    encodeJsonl: encodeJsonl,
    applyValidatedRelationships: applyValidatedRelationships,
    simulateObservation: simulateObservation,
    applyUpdates: applyUpdates,
    encodeSnapshot: encodeSnapshot
  };
});
