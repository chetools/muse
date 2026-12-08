# Editorial Loop

## What this skill is

The Editorial Loop is an opt-in companion to `writing-skills`. It reviews a document through several blind readers, a triage gate, a fresh writer, and a regression check. The writing-skills package stays the rulebook authority at every step. This skill supplies the workflow, the six roles, and the stopping rule. Its prompts live in `tools/prompts/`, one file per prompt. That directory is the only home of prompt text. The runner is `tools/run_loop.py`, and it loads its prompts from those files at runtime.

Load this skill only when the invocation gauge below is met. Otherwise work directly under `writing-skills` and use its own check passes.

## Invocation gauge

Run the loop when at least two of these five conditions hold. First, the document exceeds about 1,500 words or five sections and will undergo more than one revision round. Second, the audience spans a wide floor-to-ceiling range, so one text must serve readers far apart in prior knowledge. Third, the document is published, assigned, submitted, or sent externally, and a missed defect is costly to recall. Fourth, comprehension, rigor, logical flow, and voice can fail independently, so no single reader tests them all. Fifth, a single-pass check has already missed a defect in this document or in one of its type.

Work directly when one condition dominates instead. Direct work fits a document under about 800 words with one audience and low stakes. It also fits one dependent chain that cannot be briefed in independent pieces. It fits work whose fact base is not yet locked, because critics would test a moving target. It also fits work where coordination would cost more than the revision itself. Escalate from direct work to the loop when a single-pass check finds a Blocker. Escalate also when both progression-pass flag classes appear at once, or when sections disagree with each other.

## The six roles

### Role 1: Blind Audience Reader

This reader works as one or two personas at the document's floor and its working band. It receives the draft and its persona, and no rule files. It absorbs the former Discovery Reader, which is not a separate role here. It reports each section's point, each point's relative importance, and its findings. Its output schema carries two further fields, `other_friction` and `stop_point`. The first holds friction that fits no named category. The second states where the reader stopped, erred, or would have stopped. It also runs the closed-book probes described under Procedure. A probe asks what the text alone supports, with no answer key shown to the reader.

### Role 2: Rigor and Consistency Reader

This reader merges three former roles into one. They are the Skeptical Domain Peer, the Self-Consistency Reader, and the Prosecution. It works from the draft plus the fact base and the commitments ledger. The ledger is extracted from the draft before any reader runs. This reader tests every claim against its stated conditions and against the ledger. It argues, in prosecution form, whether the document does what it says it does. Two former instruments are retired as separate forms. The Defence brief and the Ledger-Derived Brief are retired, and their checks are folded into this reader's single brief.

### Role 3: Economy and Structure Reader

This reader merges the Subtraction Critic, the Scan Reader, and the Voice and Economy Critic. Its economy findings are removal-only. It may name text to cut, compress, or merge, and it may not propose additions. It reads headings and bullet openings as a scanning reader meets them. It also reads the settled draft for voice, rhythm, seams, and wasted words. It runs late, after the content has settled. Running it earlier wastes its pass on text that later passes will replace.

### Role 4: Triage Editor

The Triage Editor gates every finding before any edit is briefed. It applies exactly six rules, in this order. First, the fact-check hold comes before every other decision. Second, the necessity and scope gate admits only what is wrong, misleading, or missing and load-bearing. Third, the rulebook and exclusion check rejects anything that breaks the rulebook or enters an explicit exclusion. Fourth, the phase severity gate admits only the severities and categories open in the current phase. Fifth, accretion in a section is resolved by a whole-section rewrite, never by appended text. Sixth, the editor emits a section synthesis brief beside the itemised Edit Brief. The synthesis states what each affected section must become after all its items are applied.

### Role 5: Fresh Writer

The Fresh Writer is unchanged from the former loop. It receives the Edit Brief and the synthesis brief only. It never receives the raw reader reports. It treats the draft as another author's work. It executes each briefed item as a rewrite of the whole paragraph the item touches. It never splices a sentence patch into standing text. It preserves every fact, number, and scope limit in the invariants. It also runs the final check pass and the final prose read at the close of a run.

### Role 6: Deterministic Gate and Regression Verifier

This role runs the two deterministic checkers from the writing-skills package. They are `lint_prose.py` and `check_draft.py`, and both gate every edit. It then runs the regression checks in its prompt file. Those checks cover the fact base, the ledger, duplicate homes, held items, and restatement fidelity. One part of that battery is not a default. The `rule_inventory` and `self_descriptive` case testing runs only under the opt-in `--spec-audit` preset of the runner. Without that flag, the case test is reported as not run, never as passed.

## Procedure

### Step 0: Locked base

Lock four things before any reader runs. Lock the audience, stated as a floor, a working band, and a ceiling. Lock the scope statement, naming what the document owns and what belongs elsewhere. Lock the fact base, with each fact's status, scope limit, and source. Lock the claim inventory, listing each claim with its qualifiers. Extract the commitments ledger from the draft at the same time. Freeze an invariant contract from these records before any fixing begins. Where a run freezes a gate with a cost threshold, the threshold is first decomposed against the fixed inputs of the load it governs, and a threshold the decomposition shows to be unreachable may not be frozen. No reader tests a moving target, so a change to the base restarts the pass.

### Step 1: Comprehension gate

The comprehension gate runs first, before the reader passes. A fresh reader receives no rule files. It receives only the text up to each point in the document, in reading order. From that text alone it must state each section's point. It must also state each section's relative importance to the whole. Failure here is a Blocker. That Blocker closes in only two ways. The failing passage is deleted, or its whole section is rewritten. No sentence patch closes it, and no later pass overrides it.

### Step 2: Reader passes

Run the three reader roles in parallel where the work allows. The Blind Audience Reader reads for comprehension and calibration. The Rigor and Consistency Reader reads against the fact base and the ledger. The Economy and Structure Reader runs later, once content settles, as its role states. Each reader works in a clean context, blind to the other readers' reports. Each report names its findings with quotes, severity, and category. Simulated-reader agreement is weaker evidence than a human read. The readers share the writer's model and vocabulary, so their agreement bounds what the loop can claim.

### Step 3: Triage

The Triage Editor applies its six rules to the combined reports. It sorts findings into accepted edits, rejections, and fact-check holds. A claim the conclusions depend on is held until it is settled against a primary source. A claim carrying no conclusion may be kept only when it is marked in place in the delivered document. The mark states the unresolved concern at the point of the claim. Every rejection is logged with its reason, and every acceptance enters the Edit Brief. The editor also emits the synthesis brief for the affected sections.

### Step 4: Batch fixes

The Fresh Writer applies the accepted batch in one pass. Fixes are applied to their dependency closure, not item by item in isolation. A fix's closure is every passage that states, restates, or depends on the changed claim. Changing one home of a claim while leaving its other home standing is a defect. The writer rewrites whole paragraphs, as its role states. Two fix-born defects in one area end patching in that area. That circuit breaker forces a structural rewrite of the area instead of a third patch.

### Step 5: Regression

After the batch, run Role 6 over the whole document. Report the regression as a diff, not as a verdict alone. The diff states word counts by section and in total, against the previous version. It lists duplicate homes, where one claim now stands in full more than once. It reports the closed-book probe results on the revised text. It also reports the deterministic gate's flags and any check recorded as not run. A regression that the diff exposes returns the document to triage, not to the writer directly.

### Step 6: Stopping rule

Tier 2 stops at one clean cycle. A clean cycle has zero accepted edits, a clean deterministic gate, and a clean verifier. Tier 3 requires two consecutive clean cycles instead. Any accepted edit, gate flag, or verifier finding restarts the count. The phrase "until satisfied" satisfies nothing under this rule. On stopping, the runner writes a convergence handoff for a human read. The handoff lists the passages the loop is least certain of, with the run's execution record.

## Depth Pass

The Depth Pass is narrower here than in the former loop. It takes focused reads on three kinds of passage only. It reads the opening of the document. It reads the closing of the document. It reads passages that a reader pass or the comprehension gate has flagged. Each such read is focused-in-context, with the whole document and the ledger as evidence. Unflagged middle passages receive no depth read. For a published document, every sentence in the risk-ranked inventory still receives one.

## Tiers

Tier 1 is direct work with no loop, under the gauge above. Tier 2 is the loop as described, stopping at one clean cycle. Tier 3 deepens the same six roles rather than adding new ones. It adds the full roster depth within those roles, including full Depth Pass coverage. It adds a second reader pair, so key reads run twice in independent contexts. It requires two consecutive clean cycles before the run stops. Tiers govern loop depth only, and the writing standard applies in full at every tier.

## Standing elements

The frozen invariant contract is stated at Step 0 and binds every later step. The circuit breaker is stated at Step 4 and binds every fixing pass. Changes to the loop itself follow a complexity budget. A change to a role, a prompt, or the runner must merge or replace something of like size. A change that only adds is rejected unless it removes an equal burden elsewhere. Maintenance rounds inherit the re-read rule. Any passage changed in a round is new text, re-read in the next round with no settled status. Word ceilings are subordinate to rule statements. Where a ceiling and a rule conflict, the rule stands and the ceiling yields. Each of these elements is stated once, here or at its step, and nowhere else in this guide.

## Files

- `tools/prompts/` holds every prompt, with `INDEX.md` mapping former prompts to the six roles.
- `tools/run_loop.py` is the runner; it loads prompts from that directory at runtime.
- `tools/demo_prompt_loading.py` demonstrates the loading and prints each loaded prompt.
- `tools/battery_planted_test.py` is the planted-defect test of the verifier battery.
- `invariants.example.json` is the starter invariants record for a run.
- `escaped-defects-template.yaml` is the entry template for the cross-run escaped-defect log.
