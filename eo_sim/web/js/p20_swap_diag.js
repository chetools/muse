// P20.2: Teachable blocked-swap diagnosis for pin-and-swap candidates.
// Identifiers, defined at first use:
//   cand is one release candidate object from a request_pin response.
//     cand fields in use: bucket (active, weak, or singular), var_id
//     (candidate variable identifier), label (candidate display name),
//     value (candidate value, candidate units), unit (candidate units),
//     elasticity (span-normalized sensitivity, dimensionless), reason
//     (structural reason string from a solver screen), group
//     (unit_lever, stream_input, or model_parameter), block and
//     singular_block (Dulmage-Mendelsohn block name, plain text).
//   target is a pin target object or a plain target name string.
//     target fields in use: var_id or varId, label, value, and unit.
//   DOF is degrees of freedom (dimensionless count of specified values
//     minus independent equations available for specification).
//   Dulmage-Mendelsohn decomposition is a structural matching of
//     equations to variables that splits a model into blocks and flags
//     a block with no valid matching as structurally singular.
// Contract:
//   diagnose(cand, target) returns null for an active candidate, a
//     short note for a weak candidate, and one or two plain sentences
//     for a singular candidate. A null or malformed candidate also
//     returns null. describe is an alias for diagnose. blocked is a
//     Wave 2 helper: blocked(cand, target) returns a diagnosis string
//     only for a singular candidate and null in all remaining cases,
//     so a call site can guard on bucket first or on a null result.
// No solver, model, or WASM code is changed by this file.
(function () {
  "use strict";

  function textOf(value) {
    if (value == null) return "";
    return String(value).replace(/\s+/g, " ").trim();
  }

  function nameOf(obj, fallback) {
    if (!obj) return fallback;
    if (typeof obj === "string") return textOf(obj) || fallback;
    var label = textOf(obj.label || obj.name || "");
    if (label) return label;
    var id = textOf(obj.var_id || obj.varId || obj.id || "");
    if (id) return id;
    return fallback;
  }

  function unitOf(obj) {
    if (!obj || typeof obj === "string") return "";
    return textOf(obj.unit || obj.units || "");
  }

  function withUnit(name, obj) {
    var unit = unitOf(obj);
    if (!unit) return name;
    return name + " (" + unit + ")";
  }

  function blockOf(cand) {
    if (!cand) return "";
    return textOf(cand.singular_block || cand.singularBlock ||
      cand.block || cand.dm_block || cand.dmBlock || "");
  }

  function clueText(cand, target) {
    var parts = [
      textOf(cand && cand.reason),
      textOf(cand && cand.group),
      nameOf(cand, ""),
      nameOf(target, ""),
      blockOf(cand)
    ];
    return parts.join(" ").toLowerCase();
  }

  function isScaleClue(clue, cand, target) {
    if (clue.indexOf("scale") >= 0 || clue.indexOf("undetermined") >= 0) {
      return true;
    }
    var candName = nameOf(cand, "").toLowerCase();
    var targetName = nameOf(target, "").toLowerCase();
    var flowLike = candName.indexOf("flow") >= 0 ||
      candName.indexOf("feed rate") >= 0 || candName.indexOf(" s01") >= 0;
    var fractionLike = targetName.indexOf("purity") >= 0 ||
      targetName.indexOf("fraction") >= 0 ||
      targetName.indexOf("composition") >= 0;
    return flowLike && fractionLike;
  }

  function diagnose(cand, target) {
    if (!cand || typeof cand !== "object") return null;
    var bucket = textOf(cand.bucket || "").toLowerCase();
    if (bucket === "active") return null;
    if (!bucket) return null;

    var candName = withUnit(nameOf(cand, "Candidate release"), cand);
    var targetName = withUnit(nameOf(target, "pin target"), target);
    var reason = textOf(cand.reason || "");
    var block = blockOf(cand);
    var clue = clueText(cand, target);

    if (bucket === "weak") {
      return "Release of " + candName + " is allowed for " + targetName +
        ", but sensitivity is low at this operating point, so a large " +
        "change in " + candName + " moves " + targetName + " only a " +
        "small amount.";
    }
    if (bucket !== "singular") return null;

    var blockClause = block ? " in Dulmage-Mendelsohn block " + block : "";

    if (clue.indexOf("over") >= 0 && clue.indexOf("constrain") >= 0 ||
        clue.indexOf("redundant") >= 0) {
      return "Pinning " + targetName + " while releasing " + candName +
        " adds a specification without a free equation path" + blockClause +
        ", so DOF accounting breaks and mass and element balances gain a " +
        "conflicting constraint. A singular Dulmage-Mendelsohn block " +
        "means conservation equations already fix " + targetName +
        ", and release of a different independent lever is required.";
    }

    if (isScaleClue(clue, cand, target)) {
      return "Release of " + candName + " cannot hold " + targetName +
        blockClause + ", because a proportional change in flow scale " +
        "leaves every mole fraction unchanged under mass and element " +
        "balances. A composition target needs a lever inside a balance " +
        "or separation relation that changes composition, not a lever " +
        "that only sets plant scale.";
    }

    if (reason) {
      return "Release of " + candName + " cannot hold " + targetName +
        blockClause + ": " + reason.replace(/\.+$/, "") + ". " +
        "Structural singularity means no matched equation path links " +
        candName + " to " + targetName + ", so mass, element, and " +
        "energy balances leave " + targetName + " undetermined after " +
        "such a release.";
    }

    return "Release of " + candName + " cannot hold " + targetName +
      blockClause + ", because Dulmage-Mendelsohn matching leaves a " +
      "singular block with no equation path from " + candName + " to " +
      targetName + ". Mass, element, and energy balances therefore " +
      "leave " + targetName + " undetermined, and DOF stays square " +
      "only on paper.";
  }

  function blocked(cand, target) {
    if (!cand || textOf(cand.bucket || "").toLowerCase() !== "singular") {
      return null;
    }
    return diagnose(cand, target);
  }

  window.P20SwapDiag = {
    diagnose: diagnose,
    describe: diagnose,
    blocked: blocked
  };
})();
