"""End-to-end smoke test verifying every invariant of DiscoveryOrchestrator."""

from __future__ import annotations
import json
from pathlib import Path
from orchestrator import DiscoveryOrchestrator


def run_smoke() -> None:
    blind_control_verified = False

    def mock_agent(system: str, user: str, max_tools: int) -> dict:
        nonlocal blind_control_verified
        if "Systems Architect" in system:
            req = json.loads(user)
            return {
                "cut_style": req["assigned_cut_style"],
                "rationale": "Separates grader calibration from layout search.",
                "nodes": [
                    {
                        "id": "S0", "parent_id": None, "title": "Calibrate Grader",
                        "input_seam": "raw specs", "output_seam": "locked 3-class grader",
                        "exit_grader": "0/3 synthetic exploits pass", "grader_rating": "fast_exact",
                        "tag": "human_gate", "depends_on": [],
                    },
                    {
                        "id": "P1", "parent_id": None, "title": "Layout Pipeline",
                        "input_seam": "unit/stream list", "output_seam": "verified PDF",
                        "exit_grader": "Class A & B = 0 on 7 train plants", "grader_rating": "fast_exact",
                        "tag": "discovery_loop", "depends_on": ["S0"],
                    },
                    {
                        "id": "L1", "parent_id": "P1", "title": "Cycle Breaking",
                        "input_seam": "plant graph", "output_seam": "acyclic column order",
                        "exit_grader": "Linde ASU crossings <= 6", "grader_rating": "fast_exact",
                        "tag": "discovery_loop", "depends_on": ["S0"],
                    },
                ],
                "coupling_warnings": ["Tag weights must stay below hard overlap penalty."],
            }
        if "Adversarial Grader Auditor" in system:
            return {
                "exploits": [{"name": "stacked_pipes", "observed_verdict": "PASS"}],
                "grader_hardening_patches": ["Reject non-tee stacked segments in Class A."],
            }
        if "isolated engineering investigator" in system:
            payload = json.loads(user)
            mode = payload["layer3_assignment"]["control_mode"]
            if mode == "BLIND_CONTROL":
                # Structural proof: blind control NEVER receives prior_dead_ends key
                assert "prior_dead_ends" not in payload["layer3_assignment"]
                blind_control_verified = True
                return {
                    "verdict": "DEAD_END",
                    "mechanism_or_blocker": "Spectral ordering ignored nozzle heights.",
                    "verified_clues": ["Nozzle elevations must be preserved."],
                    "dead_end": {
                        "failed_action": "spectral_ordering",
                        "measured_proof": "crossings 38 -> 124",
                        "failure_type": "STRUCTURAL",
                    },
                    "candidate_patch_or_rule": None,
                    "grader_metrics": {},
                }
            # Informed worker or Option 1 parent worker succeeds
            if "Seam between children" in payload["layer3_assignment"]["target_slice"]:
                return {
                    "verdict": "L1",
                    "mechanism_or_blocker": "Lowered soft tag penalty strictly below 10,000.",
                    "verified_clues": [],
                    "dead_end": None,
                    "candidate_patch_or_rule": "soft_penalty < 10000",
                    "grader_metrics": {"igcc_pass": True},
                }
            return {
                "verdict": "L1",
                "mechanism_or_blocker": "Break recycle loops on auxiliary pumps/valves.",
                "verified_clues": [],
                "dead_end": None,
                "candidate_patch_or_rule": "aux_first_cycle_break",
                "grader_metrics": {"linde_crossings": 6},
            }
        if "Blind Code & Safety Auditor" in system:
            return {"approved": True, "defects": []}
        return {"action": "NEXT_WAVE", "new_verified_facts": [], "next_wave_assignments": []}

    def mock_train_grader(node_id: str, patch: str | None) -> dict:
        if node_id == "L1" and patch == "aux_first_cycle_break":
            return {"passed": True, "crossings": 6}
        if node_id == "P1" and patch == "soft_penalty < 10000":
            return {"passed": True, "igcc_pass": True}
        return {"passed": False}

    def mock_holdout_grader(node_id: str, patch: str | None) -> dict:
        return {"passed": patch == "soft_penalty < 10000", "plants_passed": "13/13"}

    def mock_human_gate(gate_name: str, packet: dict) -> dict:
        if gate_name == "GATE_1_TREE_SELECTION":
            return {"selected_tree": packet["candidates"][0]["tree"]}
        if gate_name == "GATE_2_GRADER_LOCK":
            return {"locked": True}
        return {"released": True, "summary": packet}

    ledger_file = Path(__file__).parent / "failure_ledger_smoke.json"
    orch = DiscoveryOrchestrator(
        problem="Automated industrial PFD layout",
        hard_limits=["100% connectivity", "0 overlaps", "0 plant-specific hardcoding"],
        agent_fn=mock_agent,
        train_grader=mock_train_grader,
        sealed_holdout_grader=mock_holdout_grader,
        human_gate=mock_human_gate,
        ledger_path=ledger_file,
        total_agent_budget=20,
    )

    tree = orch.stage1_select_tree(["by_stage", "by_subsystem"])
    orch.stage2_calibrate_grader(tree)
    leaf = next(n for n in tree["nodes"] if n["id"] == "L1")
    leaf_res = orch.run_discovery_loop(
        node=leaf,
        branch_budget=6,
        initial_assignments=[
            {"angle": "method_swap", "target_slice": "Stage 3", "first_probe": "Test spectral sort"},
            {"angle": "upstream_downstream", "target_slice": "Stage 2", "first_probe": "Test aux cycle break"},
        ],
    )
    parent = next(n for n in tree["nodes"] if n["id"] == "P1")
    parent_res = orch.stage4_integrate_parent(parent, {"L1": leaf_res["patch"]}, branch_budget=6)
    release = orch.stage5_release(parent_res["patch"])

    assert blind_control_verified, "Blind control isolation failed!"
    assert leaf_res["status"] == "VERIFIED_L1"
    assert parent_res["mode"] == "OPTION_1_THIN_RULE"
    assert release["released"] and release["summary"]["holdout_result"]["passed"]
    assert ledger_file.exists() and len(orch.ledger.entries) == 2
    print("SMOKE TEST PASSED:", json.dumps(release["summary"], indent=2))


if __name__ == "__main__":
    run_smoke()
