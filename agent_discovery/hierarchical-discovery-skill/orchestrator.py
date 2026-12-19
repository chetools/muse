"""Deterministic state-machine orchestrator for hierarchical Discovery Loops.

Design separation:
- Deterministic Python owns: stages 1-5, per-branch agent budgets, tool/wave
  caps, Failure Ledger storage (JSON), programmatic Blind Control isolation,
  Ripple/Swap integration triggers, Option 1 -> Option 2 parent seam repair,
  sealed external holdout evaluation, and 3 batched human checkpoints.
- Small single-role LLM prompts (prompts.py) own: proposing tree cuts,
  generating adversarial edge cases, testing focused leaf hypotheses,
  synthesizing wave clues, and blind diff auditing.
"""

from __future__ import annotations
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable
import json

from prompts import (
    ARCHITECT_SYSTEM,
    ADVERSARIAL_SYSTEM,
    BLIND_AUDITOR_SYSTEM,
    SYNTHESIZER_SYSTEM,
    WORKER_SYSTEM,
    build_worker_prompt,
)

# Type aliases for pluggable adapters (swap mocks for real LLM/sandbox calls)
AgentFn = Callable[[str, str, int], dict[str, Any]]  # (system, user, max_tool_calls) -> JSON
GraderFn = Callable[[str, str | None], dict[str, Any]]  # (node_id, candidate_patch) -> {"passed": bool, "metrics": ...}
HumanGateFn = Callable[[str, dict[str, Any]], dict[str, Any]]  # (gate_name, packet) -> decision


@dataclass
class Budget:
    total_agents: int
    used_agents: int = 0

    def reserve(self, count: int) -> int:
        available = max(0, self.total_agents - self.used_agents)
        granted = min(count, available)
        self.used_agents += granted
        return granted


@dataclass
class FailureLedger:
    path: Path
    entries: list[dict[str, Any]] = field(default_factory=list)

    def record(self, node_id: str, dead_end: dict[str, Any], conditions: str) -> None:
        entry = {
            "node_id": node_id,
            "failed_action": dead_end["failed_action"],
            "measured_proof": dead_end["measured_proof"],
            "system_conditions": conditions,
            "failure_type": dead_end.get("failure_type", "STRUCTURAL"),
        }
        self.entries.append(entry)
        self.path.write_text(json.dumps(self.entries, indent=2), encoding="utf-8")

    def for_node(self, node_id: str) -> list[dict[str, Any]]:
        return [e for e in self.entries if e["node_id"] == node_id]


class DiscoveryOrchestrator:
    def __init__(
        self,
        *,
        problem: str,
        hard_limits: list[str],
        agent_fn: AgentFn,
        train_grader: GraderFn,
        sealed_holdout_grader: GraderFn,  # External harness; agents never see holdout data
        human_gate: HumanGateFn,
        ledger_path: Path,
        total_agent_budget: int = 100,
        max_waves_per_loop: int = 3,
        max_worker_tool_calls: int = 6,
    ) -> None:
        self.problem = problem
        self.hard_limits = hard_limits
        self.agent_fn = agent_fn
        self.train_grader = train_grader
        self.sealed_holdout_grader = sealed_holdout_grader
        self.human_gate = human_gate
        self.ledger = FailureLedger(path=ledger_path)
        self.budget = Budget(total_agents=total_agent_budget)
        self.max_waves = max_waves_per_loop
        self.max_worker_tool_calls = max_worker_tool_calls

    # ------------------------------------------------------------------
    # STAGE 1: Competing Tree Cuts + Batched Human Checkpoint #1
    # ------------------------------------------------------------------
    def stage1_select_tree(self, cut_styles: list[str]) -> dict[str, Any]:
        candidates = []
        for style in cut_styles:
            if self.budget.reserve(1) == 0:
                break
            user = json.dumps({
                "problem": self.problem,
                "hard_limits": self.hard_limits,
                "assigned_cut_style": style,
            })
            tree = self.agent_fn(ARCHITECT_SYSTEM, user, 2)
            # Deterministic structural sanity check (never LLM self-grading)
            has_s0 = any(n["id"] == "S0" for n in tree.get("nodes", []))
            candidates.append({"style": style, "has_s0": has_s0, "tree": tree})

        decision = self.human_gate("GATE_1_TREE_SELECTION", {"candidates": candidates})
        return decision["selected_tree"]

    # ------------------------------------------------------------------
    # STAGE 2: Calibrate Grader First (S0) + Batched Human Checkpoint #2
    # ------------------------------------------------------------------
    def stage2_calibrate_grader(self, tree: dict[str, Any]) -> dict[str, Any]:
        exploits_found = []
        if self.budget.reserve(1):
            s0_node = next((n for n in tree["nodes"] if n["id"] == "S0"), tree["nodes"][0])
            res = self.agent_fn(ADVERSARIAL_SYSTEM, json.dumps(s0_node), 4)
            exploits_found = res.get("exploits", [])

        decision = self.human_gate(
            "GATE_2_GRADER_LOCK",
            {"exploits_found": exploits_found, "hard_limits": self.hard_limits},
        )
        if not decision.get("locked"):
            raise RuntimeError("Grader lock rejected at Human Gate 2; halting before optimization.")
        return decision

    # ------------------------------------------------------------------
    # STAGE 3: Leaf Discovery Loop (Code-Enforced Isolation & Wave Cap)
    # ------------------------------------------------------------------
    def run_discovery_loop(
        self,
        *,
        node: dict[str, Any],
        branch_budget: int,
        initial_assignments: list[dict[str, str]],
        include_grader_audit: bool = False,
    ) -> dict[str, Any]:
        verified_facts: list[str] = []
        assignments = list(initial_assignments)
        if include_grader_audit and not any(a["angle"] == "rules_grader" for a in assignments):
            assignments.insert(0, {
                "angle": "rules_grader",
                "target_slice": node["exit_grader"],
                "first_probe": "Verify whether grader weights or edge cases mis-score this node.",
            })

        spent_here = 0
        for wave in range(1, self.max_waves + 1):
            remaining_branch = branch_budget - spent_here
            n_workers = self.budget.reserve(min(len(assignments), remaining_branch))
            if n_workers == 0:
                return {"status": "BUDGET_EXHAUSTED", "wave": wave, "patch": None}
            spent_here += n_workers

            reports = []
            for idx in range(n_workers):
                spec = assignments[idx]
                # Enforce >=1 Blind Control worker programmatically (index 0)
                is_blind = idx == 0
                prompt = build_worker_prompt(
                    objective=f"{node['title']}: {node['input_seam']} -> {node['output_seam']}",
                    hard_limits=self.hard_limits,
                    grader_desc=node["exit_grader"],
                    verified_facts=verified_facts,
                    angle=spec["angle"],
                    target_slice=spec["target_slice"],
                    first_probe=spec["first_probe"],
                    is_blind_control=is_blind,
                    failure_ledger=self.ledger.for_node(node["id"]),
                )
                rep = self.agent_fn(WORKER_SYSTEM, prompt, self.max_worker_tool_calls)
                # Independent deterministic verification of any claimed patch
                patch = rep.get("candidate_patch_or_rule")
                det_eval = self.train_grader(node["id"], patch) if patch else {"passed": False}
                rep["deterministic_grader"] = det_eval
                reports.append(rep)

                if rep.get("dead_end"):
                    self.ledger.record(node["id"], rep["dead_end"], f"wave={wave}")
                verified_facts.extend(rep.get("verified_clues", []))

            # Fast deterministic L1 win check (never wait for consensus)
            winners = [r for r in reports if r["deterministic_grader"].get("passed")]
            if winners:
                return {
                    "status": "VERIFIED_L1",
                    "wave": wave,
                    "patch": winners[0]["candidate_patch_or_rule"],
                    "metrics": winners[0]["deterministic_grader"],
                }

            # Synthesize clues for next wave if waves remain
            if wave < self.max_waves and self.budget.reserve(1):
                spent_here += 1
                synth = self.agent_fn(
                    SYNTHESIZER_SYSTEM,
                    json.dumps({"node": node, "wave": wave, "reports": reports}),
                    1,
                )
                verified_facts.extend(synth.get("new_verified_facts", []))
                if synth.get("action") == "ESCALATE_BOUNDARY":
                    return {"status": "ESCALATED", "wave": wave, "summary": synth.get("escalation_summary")}
                assignments = synth.get("next_wave_assignments") or assignments

        return {"status": "WAVE_CAP_ESCALATE", "wave": self.max_waves, "patch": None}

    # ------------------------------------------------------------------
    # STAGE 4: Bottom-Up Parent Integration (Option 1 -> Option 2)
    # ------------------------------------------------------------------
    def stage4_integrate_parent(
        self,
        parent_node: dict[str, Any],
        child_patches: dict[str, str],
        branch_budget: int,
    ) -> dict[str, Any]:
        combined = json.dumps(child_patches)
        check = self.train_grader(parent_node["id"], combined)
        if check.get("passed"):
            return {"status": "INTEGRATED", "mode": "CLEAN", "patch": combined, "metrics": check}

        # Option 1 (try first): keep the seam, add one thin interface rule
        opt1 = self.run_discovery_loop(
            node=parent_node,
            branch_budget=max(2, branch_budget // 2),
            include_grader_audit=True,
            initial_assignments=[{
                "angle": "upstream_downstream",
                "target_slice": f"Seam between children {list(child_patches.keys())}",
                "first_probe": "Test adding one thin interface or priority rule without merging children.",
            }],
        )
        if opt1["status"] == "VERIFIED_L1":
            return {"status": "INTEGRATED", "mode": "OPTION_1_THIN_RULE", **opt1}

        # Option 2 (fallback): delete broken seam and merge colliding children
        opt2 = self.run_discovery_loop(
            node=parent_node,
            branch_budget=max(2, branch_budget // 2),
            include_grader_audit=False,
            initial_assignments=[{
                "angle": "grouping_reframing",
                "target_slice": f"Merged unit of {list(child_patches.keys())}",
                "first_probe": "Delete the broken seam and optimize the colliding children jointly.",
            }],
        )
        return {"status": opt2["status"], "mode": "OPTION_2_MERGED_SEAM", **opt2}

    # ------------------------------------------------------------------
    # STAGE 5: External Sealed Holdout + Blind Audit + Human Checkpoint #3
    # ------------------------------------------------------------------
    def stage5_release(self, final_patch: str) -> dict[str, Any]:
        # Agents NEVER see holdout data; external deterministic evaluator runs cold
        holdout_result = self.sealed_holdout_grader("WHOLE_SYSTEM_HOLDOUT", final_patch)

        audit = {"approved": False, "defects": []}
        if self.budget.reserve(1):
            # Blind Auditor sees ONLY hard limits, test metrics, and raw diff (zero chat logs)
            audit_in = json.dumps({
                "hard_limits": self.hard_limits,
                "holdout_result": holdout_result,
                "raw_diff": final_patch,
            })
            audit = self.agent_fn(BLIND_AUDITOR_SYSTEM, audit_in, 1)

        return self.human_gate(
            "GATE_3_FINAL_RELEASE",
            {
                "holdout_result": holdout_result,
                "blind_audit": audit,
                "agents_used": self.budget.used_agents,
                "ledger_entries": len(self.ledger.entries),
            },
        )
