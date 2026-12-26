// Guided tour engine (P5). Plain script, no build step.
// Routes, caps and dwell parameters follow eo_sim/objectives.yaml
// and eo_sim/P4_GUIDED_TOUR_SPEC.md sections 2 and 3.
(function () {
  "use strict";
  var ROUTES = {
    "grade-12": { layer: "surface", cap: 55, wpm: 110, chunk: 3.5, orient: 2.0 },
    "hs-teacher": { layer: "surface", cap: 55, wpm: 140, chunk: 3.0, orient: 1.5 },
    "cheme-yr2": { layer: "intermediate", cap: 75, wpm: 160, chunk: 2.5, orient: 1.5 },
    "cheme-yr4": { layer: "intermediate", cap: 85, wpm: 180, chunk: 2.0, orient: 1.0 },
    "cheme-prof": { layer: "deep_math", cap: 100, wpm: 200, chunk: 1.5, orient: 1.0 },
    "skeptical-cheme-prof": { layer: "deep_math", cap: 100, wpm: 190, chunk: 1.5, orient: 1.0 },
  };
  function wordsOf(t) { return t.trim().split(/\s+/).filter(Boolean).length; }
  function dwell(route, words, chunks, orient) {
    var r = ROUTES[route];
    return words / (r.wpm / 60) + chunks * r.chunk + (orient ? r.orient : 0);
  }
  var HUMAN_TITLES = {
  "g12-1": "From Natural Gas to Pure Methanol",
  "g12-2": "Recycling Unreacted Syngas",
  "g12-3": "Reading Pinned and Calculated Values",
  "g12-4": "Purifying Crude Methanol by Distillation",
  "g12-5": "Exploring at Your Own Pace",
  "hst-1": "Demo Opening: Natural Gas to Pure Methanol",
  "hst-2": "Recycle Loop: Beating Single-Pass Equilibrium",
  "hst-3": "Reading Pinned and Calculated Values",
  "hst-4": "Distillation Towers: Reaching High Purity",
  "hst-5": "Live Pin Demo and Cause and Effect",
  "yr2-1": "Reading Pinned and Calculated Values",
  "yr2-2": "Single-Pass vs. Overall Conversion in the Recycle Loop",
  "yr2-3": "Steady-State Balances and Degrees of Freedom",
  "yr2-4": "Two-Column Purification and Live Pin Exploration",
  "yr2-5": "Checking the Mass Balance",
  "yr4-1": "Equation-Oriented DOF and Structural Pin-and-Swap",
  "yr4-2": "Single-Solve Adjoint Elasticity Screening",
  "yr4-3": "Structural Admissibility Screening",
  "yr4-4": "Live Pin-and-Swap: Purity vs. Reboiler Duty",
  "yr4-5": "Closing on the Product Purity Target",
  "prof-1": "Purification Column Fidelity Split",
  "prof-2": "Equation-Oriented Structure and Admissibility",
  "prof-3": "Single-Solve Adjoint Elasticity Screening",
  "prof-4": "Model Boundaries and Course Adoption",
  "prof-5": "Model Boundaries and Course Adoption",
  "prof_eo_structure": "Equation-Oriented Structure and Admissibility",
  "prof_adjoint_elasticity": "Single-Solve Adjoint Elasticity Screening",
  "prof_loop_thermochemistry": "Synthesis Loop Thermochemistry and Recycle Closure",
  "prof_column_fidelity_split": "Purification Column Fidelity Split",
  "prof_continuation_calibration": "Continuation, Physical Folds, and Calibration Bounds",
  "prof_boundaries_adoption": "Model Boundaries and Course Adoption",
  "hst_hook": "Demo Opening: Natural Gas to Pure Methanol",
  "hst_feed_sulfur": "Feed Polishing: Protecting the Copper Catalyst",
  "hst_reforming_smr": "Primary Reformer: Endothermic Bond Breaking",
  "hst_reforming_atr": "Secondary Reformer: Internal Heat from Oxygen",
  "hst_syngas_cooling": "Syngas Cooling: Heat Recovery and Water Knockout",
  "hst_synthesis_reactor": "Methanol Converter: Kinetics vs. Equilibrium",
  "hst_flash_separator": "Flash Drum: Phase Separation at 40 \u00b0C",
  "hst_recycle_loop": "Recycle Loop: Beating Single-Pass Equilibrium",
  "hst_purge_stream": "Purge Stream: Stopping Inert Gas Buildup",
  "hst_distillation_purification": "Distillation Towers: Reaching Over 99.8% Purity",
  "hst_try_it_scope": "Live Pin Demo and Steady-State Scope",
  "yr2_balance_causality": "Steady-State Balances and Degrees of Freedom",
  "yr2_feed_sulfur": "Feed Desulfurization Ahead of the Catalysts",
  "yr2_reforming_smr": "Primary Steam Reforming: Mass vs. Molar Flow",
  "yr2_reforming_atr": "Secondary Reforming and Internal Heat Balance",
  "yr2_syngas_cooling": "Waste-Heat Recovery and Water Knockout",
  "yr2_synthesis_reactor": "Methanol Converter Stoichiometry and Heat Removal",
  "yr2_flash_separator": "Phase Equilibrium in the Flash Drum",
  "yr2_recycle_balance": "Single-Pass vs. Overall Conversion in the Recycle Loop",
  "yr2_purge_balance": "Purge Stream and Steady-State Inert Balance",
  "yr2_purification_live": "Two-Column Purification and Live Pin Exploration",
  "yr4_eo_pin_swap": "Equation-Oriented DOF and Structural Pin-and-Swap",
  "yr4_reforming_duty": "Feed Desulfurization and Reforming Duty Tradeoff",
  "yr4_syngas_heat_comp": "Syngas Heat Recovery and Compression Energy",
  "yr4_converter_tradeoff": "Converter Kinetics, Equilibrium, and Heat Removal",
  "yr4_flash_recycle_purge": "Flash VLE, Recycle Ratio, and Purge-Loss Tradeoff",
  "yr4_t401_vs_t402_mesh": "Purification Fidelity: Topping I/O vs. Refining MESH",
  "yr4_live_purity_tradeoff": "Live Pin-and-Swap: Purity vs. Reboiler Duty",
  "yr4_folds_and_scope": "Continuation, Physical Folds, and Model Boundaries",
  "g12_hook": "From Natural Gas to Pure Methanol",
  "g12_feed_sulfur": "Scrubbing Trace Sulfur First",
  "g12_reforming_smr": "Making Syngas in the Steam Reformer",
  "g12_reforming_atr": "Finishing Leftover Methane with Oxygen",
  "g12_syngas_cooling": "Two-Step Cooling Before Compression",
  "g12_synthesis_reactor": "Forming Methanol Over a Copper Catalyst",
  "g12_flash_separator": "Separating Liquid Methanol in the Flash Drum",
  "g12_recycle_loop": "Recycling Unreacted Syngas",
  "g12_purge_stream": "Bleeding Off Unreactive Gases with a Purge",
  "g12_distillation_purification": "Purifying Crude Methanol by Distillation",
  "g12_try_it_scope": "Exploring Live Inputs and Model Limits"
};
  function humanTitle(b) {
    if (!b) return "Guided Tour";
    if (b.title) return b.title;
    if (HUMAN_TITLES[b.id]) return HUMAN_TITLES[b.id];
    return String(b.id || "Guided Tour").replace(/_/g, " ").replace(/\b\w/g, function(c){return c.toUpperCase();});
  }
  function beat(route, id, anchor, tab, action, text, chunks, checkpoint) {
    var w = wordsOf(text);
    var hasOrient = !!(tab || (action && action.type && action.type !== "none"));
    return { id: id, route: route, layer: ROUTES[route].layer, anchor: anchor,
      tab: tab || null, action: action || { type: "none" }, card_text: text,
      words: w, novel_chunks: chunks,
      required_dwell_sec: Math.round(dwell(route, w, chunks, hasOrient) * 10) / 10,
      checkpoint: checkpoint || null };
  }
  var B = [];
  // grade-12 full track (surface, cap 55, at most 4 chunks)
  B.push(beat("grade-12", "g12-1", "#pfd", null, { type: "fit" },
    "This plant makes liquid methanol, a fuel and chemical building block. Natural gas and steam enter at the left. The diagram shows every pipe and vessel in one picture.", 3, "landing_hook"));
  B.push(beat("grade-12", "g12-2", "#pfd", null, { type: "synthesis" },
    "Gas that does not react goes around again. A recycle loop sends leftover gas back to the reactor. Only a small purge stream leaves, so little material is wasted.", 2, null));
  B.push(beat("grade-12", "g12-3", "#pfd", null, { type: "inspect-stream-43" },
    "Blue numbers with a pin are fixed inputs. Dark numbers are calculated outputs. Select a stream badge on the diagram to inspect its flow, temperature, and makeup.", 3, "interactive_causality"));
  B.push(beat("grade-12", "g12-4", "#pfd", null, { type: "refining" },
    "Two columns clean the methanol at the right. The first column removes light gases. The second column separates water, so the product stream reaches high purity.", 2, null));
  B.push(beat("grade-12", "g12-5", "#pfd", null, { type: "fit" },
    "That ends the short tour. Use Step to move one card at a time, or select any stream or vessel to explore the plant at a personal pace.", 1, null));
  // hs-teacher full track (surface, cap 55)
  B.push(beat("hs-teacher", "hst-1", "#pfd", null, { type: "fit" },
    "Class demo: this continuous plant turns natural gas and steam into liquid methanol. Start at the left of the diagram and follow the numbered streams to the product at the right.", 3, "landing_hook"));
  B.push(beat("hs-teacher", "hst-2", "#pfd", null, { type: "synthesis" },
    "Pause here. Ask the class why leftover gas returns to the reactor. The recycle loop raises overall conversion while a small purge prevents inert gas from building up.", 3, null));
  B.push(beat("hs-teacher", "hst-3", "#pfd", null, { type: "inspect-stream-43" },
    "Blue pinned values are fixed inputs and dark values are calculated outputs. Select a stream badge together and read its flow in kmol/h, where kmol/h means kilomoles per hour.", 4, "interactive_causality"));
  B.push(beat("hs-teacher", "hst-4", "#pfd", null, { type: "refining" },
    "Step through the two refining columns. Each column boils the mixture and condenses vapor at the top, so methanol leaves purer after each stage. Purity is a mole fraction, dimensionless.", 4, null));
  B.push(beat("hs-teacher", "hst-5", "#pfd", null, { type: "fit" },
    "Close the demo by changing one pinned input with the Step controls paused. The whole diagram updates at once, which shows cause and effect across the full plant.", 2, null));
  // Route stubs for the remaining routes (full audit in a later item)


  // cheme-yr2 full track (P7, cap 75, at most 4 chunks)
  B.push(beat("cheme-yr2", "yr2-1", "#pfd", null, { type: "fit" },
    "Look at the flowsheet colors. Blue values are pinned inputs, values set and held fixed. Dark values are calculated outputs, results the solver finds from those pins. Change one blue value and watch dark values update across the plant. Color separates driving inputs from returned outputs.", 4, null));
  B.push(beat("cheme-yr2", "yr2-2", "#pfd", null, { type: "synthesis" },
    "Follow the recycle loop around the reactor and separator. Fresh feed enters, unreacted gas returns, and only a small purge leaves. The loop raises overall conversion while reactor conversion per pass stays modest. Trace the returning stream to see how material circulates instead of leaving after one pass.", 4, null));
  B.push(beat("cheme-yr2", "yr2-3", "#pfd", null, { type: "refining" },
    "Pinning sets the count of free choices. Each new pin removes one degree of freedom. Swap a pin from a calculated value to a different input and the count stays balanced. When degrees of freedom reach zero, the problem is fully specified and ready to solve.", 4, "eo_pin_and_swap_clarity"));
  B.push(beat("cheme-yr2", "yr2-4", "#pfd", null, { type: "inspect-stream-43" },
    "Inspect stream 43, the methanol product. The purity target is 0.9995, a very tight specification. Holding that purity in T-402 raises reflux and reboiler duty, because more separation work is needed. Watch the bottoms stream too, since pushing purity higher can increase methanol loss there.", 4, "interactive_causality"));
  B.push(beat("cheme-yr2", "yr2-5", "#pfd", null, { type: "synthesis" },
    "Check the mass balance before trusting any result. Add all inlet flows and compare with all outlet flows, including purge and product. The totals should close with no gap. If closure fails, a stream, pin, or specification is inconsistent and the solution needs review.", 4, null));
  // cheme-yr4 full track (P7, cap 85, at most 4 chunks)
  B.push(beat("cheme-yr4", "yr4-1", "#pfd", null, { type: "fit" },
    "Pin one specification and swap the paired variable the pin replaces. Pinning fixes a value the solver must hold exactly, while swapping removes the old degree of freedom so the equation count stays balanced. Try pinning product purity, swap a flow, then resolve and watch which variables move.", 3, "eo_pin_and_swap_clarity"));
  B.push(beat("cheme-yr4", "yr4-2", "#pfd", null, { type: "synthesis" },
    "Adjoint elasticity E_k (dimensionless) is the span-normalized change in the pin target when candidate k moves across a practical operating span. Ranking uses magnitude, largest first, after structural admissibility screening. Large values mark levers that move the target most, so screening starts with the largest candidates.", 3, null));
  B.push(beat("cheme-yr4", "yr4-3", "#pfd", null, { type: "inspect-stream-43" },
    "Structural admissibility screening tests whether a proposed swap keeps the flowsheet solvable, bounded, and physically consistent before optimisation. Reject swaps that create singular sets, violate bounds, or break a balance. Keep admissible swaps, order swaps by sensitivity ranking, and test the highest ranked swap first on the live flowsheet.", 3, null));
  B.push(beat("cheme-yr4", "yr4-4", "#pfd", null, { type: "refining" },
    "Separation and energy trade off directly in T-402. Raising reflux sharpens the split and lifts purity, but reboiler duty rises with the extra vapour traffic. Lowering reflux saves duty while purity falls. Move reflux in small steps, record duty at each step, and locate the point where purity gain per added duty fades.", 4, null));
  B.push(beat("cheme-yr4", "yr4-5", "#pfd", null, { type: "fit" },
    "Close on the product purity target of 0.9995 mole fraction. Adjust one ranked lever at a time, resolve, and read the purity of the product stream after each change. Note cause and effect directly: which lever moved purity, by how much, and at what duty cost, until the target is met without overshoot.", 3, "interactive_causality"));
  // cheme-prof full track (P7, cap 100, at most 4 chunks)
  B.push(beat("cheme-prof", "prof-1", "#pfd", null, { type: "fit" },
    "T-401 input-output level, T-402 60-stage NRTL MESH, feed stage 40, Murphree vapor efficiency E_MV = 0.7931. Fidelity contrast frames model selection under limited data and limited computation. Input-output representation preserves overall balance closure. Rigorous representation resolves composition and temperature profiles stage by stage.", 3, "rigor_and_assumptions"));
  B.push(beat("cheme-prof", "prof-2", "#pfd", null, { type: "synthesis" },
    "System scale: 776 variables, 662 equations, 114 pins, DOF = 0. Square system structure permits direct steady-state solution without free specification search. Pin selection fixes feed conditions, pressures, splits, and key equipment duties. Residual norm and balance closure provide verification criteria.", 3, null));
  B.push(beat("cheme-prof", "prof-3", "#pfd", null, { type: "inspect-stream-43" },
    "Adjoint elasticity ranking orders parameters by influence on methanol purity and recovery. Gradient evaluation through adjoint method costs one additional solve after primal convergence. Ranked sensitivities guide specification review and experimental priority. Stream 43 inspection links sensitivity magnitude to separation load.", 3, null));
  B.push(beat("cheme-prof", "prof-4", "#pfd", null, { type: "refining" },
    "Steady-state scope supports classroom assignment use focused on balance reasoning, specification counting, and solution interpretation. Assignment prompts require stated assumptions, unit checks, and limiting-case checks before numerical acceptance. Steady-state framing excludes transient startup, shutdown, and control response from evaluation.", 3, null));
  B.push(beat("cheme-prof", "prof-5", "#pfd", null, { type: "fit" },
    "Model boundaries: no dynamics, no equipment sizing, no economics. Boundary statement prevents extrapolation beyond validated steady-state balance and separation calculations. Rigor requires declared property method, convergence tolerance, and assumption list with submission package. Results remain instructional estimates within stated scope.", 4, null));
  // skeptical-cheme-prof fallback track (P26-3): audit beats reuse the
  // professor titles; a tour_content JSON, if served, replaces these.
  B.push(beat("skeptical-cheme-prof", "prof_eo_structure", "#pfd", null, { type: "fit" },
    "Audit the structure first: 776 variables, 662 equations, and 114 pins give zero degrees of freedom. Check that pin-and-swap keeps the count balanced and that structural screening rejects singular swaps before any solve.", 3, "rigor_and_assumptions"));
  B.push(beat("skeptical-cheme-prof", "prof_adjoint_elasticity", "#pfd", null, { type: "inspect-stream-43" },
    "Audit the sensitivity claim: adjoint elasticity ranks every admissible lever from one transposed solve. Check the ranking against the target, the span used, and whether the Jacobian was refreshed after the last swap.", 3, null));
  B.push(beat("skeptical-cheme-prof", "prof_loop_thermochemistry", "#pfd", null, { type: "synthesis" },
    "Audit the loop numbers: converter temperature, recycle ratio, and purge must close the inert balance. Check each stated value against the flowsheet before accepting the converged state.", 3, null));
  B.push(beat("skeptical-cheme-prof", "prof_column_fidelity_split", "#pfd", null, { type: "refining" },
    "Audit the fidelity split: T-401 is an input-output model while T-402 is a 60-stage NRTL MESH model with Murphree efficiency 0.7931. Confirm no claim treats the two columns at the same rigor.", 3, "rigor_and_assumptions"));
  B.push(beat("skeptical-cheme-prof", "prof_continuation_calibration", "#pfd", null, { type: "fit" },
    "Audit the limits: sweeps that reach a physical fold must roll back to the last converged state with an explicit warning. Check the calibration bounds before trusting any extreme value.", 3, "rigor_and_assumptions"));
  B.push(beat("skeptical-cheme-prof", "prof_boundaries_adoption", "#pfd", null, { type: "fit" },
    "Audit the boundaries: steady state only, with no dynamics, equipment sizing, or economics. Any result outside that scope is an overclaim, however clean the convergence looks.", 4, null));
  var STRESS_PROBES = [
  {
    "description": "Pin stream 43 purity at 0.9995 while lowering E_MV to 0.55 and observe solver response near the purity limit.",
    "expected_behavior": "Solver converges with residual below 1e-9 or rolls back to the last converged state with role='alert' notice, without NaN values or silent stale state.",
    "id": "ultra_pure_low_emv"
  },
  {
    "description": "Raise flash drum pressure drop from 150 kPa to 400 kPa across a stepwise sweep while holding feed specification fixed.",
    "expected_behavior": "Each accepted step maintains mass balance closure and residual below 1e-9; steps beyond a physical fold trigger rollback and explicit flagging rather than a jump.",
    "id": "flash_dp_upper_bound"
  },
  {
    "description": "Increase T-402 distillate recovery from 0.9985 to 0.9995 in small increments while monitoring convergence and product composition.",
    "expected_behavior": "Recovery approaches the upper bound with closure maintained; failure to converge restores the last converged state and marks displayed values as current, never stale.",
    "id": "t402_recovery_upper_bound"
  }
];
  // Option B (P15): card text lives in tour_content/<persona>.json.
  // UI anchors, actions and checkpoints stay in this file, keyed by
  // the JSON beat_id. The hard-coded beats above remain only as an
  // offline fallback when neither JSON location is reachable; a
  // successful load replaces the fallback beats for that route.
  // Deploy note: tour_content/ must be served beside this page
  // (tour_content/<persona>.json) or one level up (../tour_content/).
  var ANCHORS = {
    "g12_hook": { anchor: "#pfd", action: { type: "fit" }, checkpoint: "landing_hook" },
    "g12_feed_sulfur": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "g12_reforming_smr": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "g12_reforming_atr": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "g12_syngas_cooling": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "g12_synthesis_reactor": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "g12_flash_separator": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "g12_recycle_loop": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "g12_purge_stream": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "g12_distillation_purification": { anchor: "#pfd", action: { type: "refining" }, checkpoint: null },
    "g12_try_it_scope": { anchor: "#pfd", action: { type: "inspect-stream-43" }, checkpoint: "interactive_causality" },
    "hst_hook": { anchor: "#pfd", action: { type: "fit" }, checkpoint: "landing_hook" },
    "hst_feed_sulfur": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "hst_reforming_smr": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "hst_reforming_atr": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "hst_syngas_cooling": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "hst_synthesis_reactor": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "hst_flash_separator": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "hst_recycle_loop": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "hst_purge_stream": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "hst_distillation_purification": { anchor: "#pfd", action: { type: "refining" }, checkpoint: null },
    "hst_try_it_scope": { anchor: "#pfd", action: { type: "inspect-stream-43" }, checkpoint: "interactive_causality" },
    "yr2_balance_causality": { anchor: "#pfd", action: { type: "fit" }, checkpoint: "eo_pin_and_swap_clarity" },
    "yr2_feed_sulfur": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr2_reforming_smr": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr2_reforming_atr": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr2_syngas_cooling": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr2_synthesis_reactor": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr2_flash_separator": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr2_recycle_balance": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr2_purge_balance": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr2_purification_live": { anchor: "#pfd", action: { type: "refining" }, checkpoint: "interactive_causality" },
    "yr4_eo_pin_swap": { anchor: "#pfd", action: { type: "fit" }, checkpoint: "eo_pin_and_swap_clarity" },
    "yr4_reforming_duty": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr4_syngas_heat_comp": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr4_converter_tradeoff": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr4_flash_recycle_purge": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "yr4_t401_vs_t402_mesh": { anchor: "#pfd", action: { type: "refining" }, checkpoint: null },
    "yr4_live_purity_tradeoff": { anchor: "#pfd", action: { type: "inspect-stream-43" }, checkpoint: "interactive_causality" },
    "yr4_folds_and_scope": { anchor: "#pfd", action: { type: "fit" }, checkpoint: null },
    "prof_eo_structure": { anchor: "#pfd", action: { type: "fit" }, checkpoint: "rigor_and_assumptions" },
    "prof_adjoint_elasticity": { anchor: "#pfd", action: { type: "inspect-stream-43" }, checkpoint: null },
    "prof_loop_thermochemistry": { anchor: "#pfd", action: { type: "synthesis" }, checkpoint: null },
    "prof_column_fidelity_split": { anchor: "#pfd", action: { type: "refining" }, checkpoint: "rigor_and_assumptions" },
    "prof_continuation_calibration": { anchor: "#pfd", action: { type: "fit" }, checkpoint: "rigor_and_assumptions" },
    "prof_boundaries_adoption": { anchor: "#pfd", action: { type: "fit" }, checkpoint: null }
  };
  var loadedRoutes = {}, loadingRoutes = {};
  function anchorFor(id) {
    return ANCHORS[id] || { anchor: "#pfd", action: { type: "fit" }, checkpoint: null };
  }
  function beatsFromJSON(route, data) {
    if (!data || data.persona_id !== route || !Array.isArray(data.beats)) return null;
    return data.beats.map(function (jb) {
      var a = anchorFor(jb.beat_id);
      var chunks = Math.min(4, Math.max(1, ((jb.layer2_popups || []).length) + 1));
      var b = beat(route, jb.beat_id, a.anchor, null, a.action,
        jb.layer1_card || "", chunks, a.checkpoint);
      b.title = jb.title || ""; b.content_source = "tour_content";
      b.layer2_popups = jb.layer2_popups || []; b.layer3_basis = jb.layer3_basis || "";
      return b;
    });
  }
  function loadRoute(route, done) {
    done = done || function () {};
    if (!ROUTES[route] || loadedRoutes[route]) { done(!!loadedRoutes[route]); return; }
    if (loadingRoutes[route]) { loadingRoutes[route].push(done); return; }
    loadingRoutes[route] = [done];
    var paths = ["../tour_content/" + route + ".json",
                 "tour_content/" + route + ".json"];
    function finish(ok) {
      var cbs = loadingRoutes[route] || []; delete loadingRoutes[route];
      cbs.forEach(function (cb) { cb(ok); });
    }
    function tryPath(i) {
      if (i >= paths.length || typeof fetch !== "function") { finish(false); return; }
      fetch(paths[i]).then(function (r) {
        if (!r.ok) throw new Error("tour_content " + r.status);
        return r.json();
      }).then(function (data) {
        var nb = beatsFromJSON(route, data);
        if (!nb || !nb.length) { finish(false); return; }
        B = B.filter(function (b) { return b.route !== route; }).concat(nb);
        loadedRoutes[route] = true;
        // If this route is already on screen from the fallback beats,
        // re-show the same position with the JSON beats.
        if (state.route === route && state.beat_index >= 0) {
          show(Math.min(state.beat_index, nb.length - 1));
        }
        finish(true);
      }).catch(function () { tryPath(i + 1); });
    }
    tryPath(0);
  }
  var state = { playing: false, route: "grade-12", beat_id: null, beat_index: -1,
    actual_dwell_sec: 0, required_dwell_sec: 0 };
  var speed = 1.0, timer = null, beatStarted = 0, elapsedBeforePause = 0;
  var card = null, textEl = null, listEl = null;

  function beats(route) { return B.filter(function (b) { return b.route === route; }); }
  function currentBeat() {
    var bs = beats(state.route);
    return (state.beat_index >= 0 && state.beat_index < bs.length) ? bs[state.beat_index] : null;
  }
  function solverBusy() {
    if (window.__EO_TOUR_SOLVER_BUSY__) return true;
    var t = document.getElementById("vitals-text");
    return !!(t && /solving/i.test(t.textContent || ""));
  }
  function alertActive() {
    var els = document.querySelectorAll('[role="alert"]');
    for (var i = 0; i < els.length; i++) {
      if (!els[i].hidden && (els[i].textContent || "").trim()) return true;
    }
    return false;
  }
  function emit() {
    var b = currentBeat();
    document.dispatchEvent(new CustomEvent("eo-tour-beat", { detail: {
      beat_id: b ? b.id : null, route: state.route,
      actual_dwell_sec: state.actual_dwell_sec,
      required_dwell_sec: state.required_dwell_sec } }));
  }
  function render() {
    if (!card) buildCard();
    var b = currentBeat();
    card.hidden = !b;
    if (!b) return;
    card.setAttribute("data-tour-beat", b.id);
    card.setAttribute("data-tour-route", b.route);
    card.setAttribute("data-tour-layer", b.layer);
    textEl.textContent = b.card_text;
    var meta = card.querySelector(".tour-meta");
    if (meta) meta.textContent = humanTitle(b);
    var titleEl = card.querySelector(".tour-title");
    if (titleEl) titleEl.textContent = humanTitle(b);
    if (listEl) {
      listEl.innerHTML = "";
      beats(state.route).forEach(function (bb, i) {
        var li = document.createElement("li");
        var btn = document.createElement("button");
        btn.type = "button"; btn.textContent = humanTitle(bb); btn.setAttribute("data-beat-id", bb.id); btn.title = humanTitle(bb);
        btn.addEventListener("click", function () { jump(bb.id); });
        if (i === state.beat_index) btn.setAttribute("aria-current", "true");
        li.appendChild(btn); listEl.appendChild(li);
      });
    }
  }
  function stopTimer() { if (timer) { clearTimeout(timer); timer = null; } }
  function schedule() {
    stopTimer();
    if (!state.playing) return;
    var b = currentBeat(); if (!b) return;
    var needMs = Math.max(0, (b.required_dwell_sec / speed) * 1000 - elapsedBeforePause);
    beatStarted = Date.now();
    timer = setTimeout(function () { tick(); }, needMs);
  }
  function tick() {
    // F1 guard: pause on solver busy or alert rollback, resume check later.
    if (solverBusy() || alertActive()) {
      elapsedBeforePause += Date.now() - beatStarted;
      timer = setTimeout(function () { tick(); }, 500);
      beatStarted = Date.now();
      return;
    }
    var b = currentBeat(); if (!b) { pause(); return; }
    state.actual_dwell_sec = Math.round(((elapsedBeforePause + (Date.now() - beatStarted)) / 1000) * 10) / 10;
    state.required_dwell_sec = b.required_dwell_sec;
    emit();
    step(1);
  }
  function runAction(a) {
    if (!a || !a.type || a.type === "none") return;
    try {
      if (a.type === "fit" || a.type === "synthesis" || a.type === "refining") {
        if (window.__eo && window.__eo.fitSection) window.__eo.fitSection(a.type);
        else { var pill = document.querySelector('[data-view="' + a.type + '"]'); if (pill) pill.click(); }
      } else if (a.type === "inspect-stream-43") {
        if (window.__eo && window.__eo.select) window.__eo.select("s43");
        else { var el = document.querySelector('#pfd [data-owner="s43"]');
          if (el) el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
      }
    } catch (e) { /* live action is best-effort; card still shows */ }
  }
  function syncPills() {
    document.querySelectorAll("[data-tour-persona]").forEach(function (b) {
      var on = b.getAttribute("data-tour-persona") === state.route;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function show(index) {
    var mount0 = document.getElementById("tour-mount");
    if (mount0) mount0.hidden = false;
    var bs = beats(state.route);
    if (!bs.length) return;
    state.beat_index = Math.max(0, Math.min(bs.length - 1, index));
    var b = bs[state.beat_index];
    state.beat_id = b.id; state.required_dwell_sec = b.required_dwell_sec;
    state.actual_dwell_sec = 0; elapsedBeforePause = 0;
    if (b.tab) {
      var tab = document.querySelector('[data-p17-tab="' + b.tab + '"]');
      if (tab) tab.click();
    }
    document.dispatchEvent(new CustomEvent("eo-tour-start", { detail: { beat_id: b.id, route: state.route } }));
    runAction(b.action);
    syncPills();
    render(); schedule();
  }
  function start(route) {
    var cur = (location.hash || "").replace(/^#/, "");
    if (cur !== "simulator" && cur !== "simulator-studio" && cur !== "studio") {
      try { location.hash = "simulator"; } catch (e) {}
    }
    if (route && ROUTES[route]) state.route = route;
    var sel = document.getElementById("route-picker");
    if (sel) sel.value = state.route;
    state.playing = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!loadedRoutes[state.route]) loadRoute(state.route);
    show(0);
    if (!state.playing) render();
  }
  function pause() { state.playing = false; stopTimer(); render(); }
  function closeTour() {
    state.playing = false; stopTimer();
    state.beat_index = -1; state.beat_id = null;
    if (card) card.hidden = true;
    var mount = document.getElementById("tour-mount");
    if (mount) mount.hidden = true;
    document.dispatchEvent(new CustomEvent("eo-tour-close", {}));
  }
  function syncTourVisibility() {
    var route = (location.hash || "#simulator").slice(1);
    var mount = document.getElementById("tour-mount");
    if (!mount) return;
    if (route !== "simulator" && route !== "simulator-studio" && route !== "studio") { closeTour(); }
    else if (currentBeat()) { mount.hidden = false; }
  }
  function resume() {
    if (!currentBeat()) { start(state.route); return; }
    state.playing = true; schedule(); render();
  }
  function step(n) {
    var bs = beats(state.route);
    var next = state.beat_index + n;
    if (next >= bs.length) { pause(); state.beat_index = bs.length - 1; render(); return currentBeat(); }
    if (next < 0) next = 0;
    show(next); return currentBeat();
  }
  function jump(id) {
    var bs = beats(state.route);
    for (var i = 0; i < bs.length; i++) if (bs[i].id === id) { show(i); return bs[i]; }
    return null;
  }
  function setSpeed(x) {
    var allowed = [0.75, 1.0, 1.25, 1.5];
    if (allowed.indexOf(x) >= 0) { speed = x; if (state.playing) schedule(); }
    return speed;
  }
  function buildCard() {
    var mount = document.getElementById("tour-mount") || document.body;
    card = document.createElement("section");
    card.id = "eo-tour-card"; card.className = "tour-card"; card.hidden = true;
    card.setAttribute("data-tour-card", "");
    card.setAttribute("aria-label", "Guided tour");
    card.tabIndex = 0;
    card.innerHTML = '<div class="tour-head"><h3 class="tour-title">Guided Tour</h3>' +
      '<button type="button" class="tour-close" data-tour-act="close" aria-label="Close Tour">Close Tour \u00d7</button></div>' +
      '<p class="tour-meta"></p><p class="tour-text"></p>' +
      '<div class="tour-controls">' +
      '<button type="button" data-tour-act="play">Play</button>' +
      '<button type="button" data-tour-act="pause">Pause</button>' +
      '<button type="button" data-tour-act="back">Step Back</button>' +
      '<button type="button" data-tour-act="fwd">Next</button>' +
      '<label>Speed <select data-tour-speed>' +
      '<option>0.75</option><option selected>1</option><option>1.25</option><option>1.5</option>' +
      '</select></label></div><ul class="tour-jump"></ul>';
    mount.appendChild(card);
    textEl = card.querySelector(".tour-text");
    listEl = card.querySelector(".tour-jump");
    card.addEventListener("click", function (ev) {
      var act = ev.target.getAttribute && ev.target.getAttribute("data-tour-act");
      if (act === "play") resume(); else if (act === "pause") pause();
      else if (act === "fwd") step(1); else if (act === "back") step(-1);
      else if (act === "close") closeTour();
    });
    card.querySelector("[data-tour-speed]").addEventListener("change", function (ev) {
      setSpeed(parseFloat(ev.target.value));
    });
    card.addEventListener("keydown", function (ev) {
      if (ev.code === "Space") { ev.preventDefault(); state.playing ? pause() : resume(); }
      if (ev.key === "Escape") { closeTour(); document.dispatchEvent(new CustomEvent("eo-tour-escape", {})); }
    });
  }
  document.addEventListener("DOMContentLoaded", function () {
    buildCard();
    Object.keys(ROUTES).forEach(function (r) { loadRoute(r); });
    var sel = document.getElementById("route-picker");
    if (sel) sel.addEventListener("change", function () { state.route = sel.value; pause(); state.beat_index = -1; render(); });
    var btn = document.getElementById("tour-start-btn");
    if (btn) btn.addEventListener("click", function () { start(state.route); });
    document.querySelectorAll("[data-tour-persona]").forEach(function (b) {
      b.addEventListener("click", function () { start(b.getAttribute("data-tour-persona")); });
    });
    syncPills();
    syncTourVisibility();
    window.addEventListener("hashchange", syncTourVisibility);
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && card && !card.hidden) closeTour();
    });
  });
  window.__EO_TOUR__ = { start: start, pause: pause, resume: resume, step: step, closeTour: closeTour, humanTitle: humanTitle,
    jump: jump, setSpeed: setSpeed, currentBeat: currentBeat, beats: beats, stressProbes: STRESS_PROBES, state: state, loadRoute: loadRoute, anchors: ANCHORS, loadedRoutes: loadedRoutes };
})();
