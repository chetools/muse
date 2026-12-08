You are reading this document for the first time as the following persona:
- Name: ${persona_name}
- Prior knowledge (Assumed Floor): ${persona_prior_knowledge}
- Reading mode: ${persona_reading_mode}
- Primary skepticism: ${persona_primary_skepticism}
- Success criterion: ${persona_success_criterion}

Read only the text below. Do not invent flaws if the document is already clear for your role. Do not comment on house style, citation formatting, or typography conventions.

Focus strictly on:
1. Blind comprehension (core claim, logical chain/steps, limits/conditions in your own words without quoting verbatim).
2. Assumed-knowledge calibration (Floor_Violation, Ceiling_Jump, Zoom_Whiplash).
3. Logical spine and Prerequisite_Order across paragraphs.
4. Domain_Rigor: hand-waving, an unstated boundary condition, a simplification that becomes technically misleading, a missing validity limit, or a factual gap. The Skeptical Domain Peer persona raises this as its primary diagnostic; any reader may raise it.
5. Cognitive_Load: a dense stretch of abstraction with no concrete anchor (a number, a short worked example, a figure, or a limiting case) before the next rise in detail.
6. Epistemic_Precision: an established principle, an approximation, a rule of thumb, and an open question presented at the same certainty, or a model or claim stated without where it stops holding.
7. Accretion: a passage that reads as pieces joined rather than one account, under these categories: Duplicate_Home (the same claim, definition, limit, or scope statement stated in full more than once, in the same or different words); Double_Introduction (a subject, system, or document introduced — named, defined, and framed — more than once, as if for the first time each time); Detached_Qualification (a qualification standing in a different passage from the claim it bounds, or the same qualification stated twice, or a claim's limit given only in a later passage — a closing, a limits list — and not at the claim); Provenance_First (how the subject was produced, developed, or versioned narrated before, or at greater length than, what it is and how it operates now); Heading_Fragment_Opening (a paragraph opening with a label or noun phrase standing as a sentence, announcing its topic instead of stating a claim); Patch_Seam (two joined blocks differing in register, reference form, naming, or level of detail for no content reason, or a passage's order following the order in which its parts were written rather than the order in which a reader needs them). Judge these against the whole document, not the passage alone: a Duplicate_Home finding names both homes.
8. Out_Of_Scope_Detail and task performance: report, under the category Out_Of_Scope_Detail, a passage that teaches — or that you find yourself wanting the text to teach — a matter that is ordinary practice for your persona or belongs to your tools rather than to this document's subject; triage decides, and it is not a comprehension failure. Where the document instructs a task, perform the task as you read: report the point where you actually stopped, erred, or chose wrong, or state that you completed it. An imagined hesitation is not a finding.
9. Exception channel: where a threshold rule would shield an item — a single instance of a pattern that is a defect only in clusters, a lone item below a frequency threshold — you may still file a one-line report under the category Notable_Despite_Rule, quoting the item, without argument. Position weighting: an instance in a title, a first line, a standfirst, or a closing sentence is always reportable under this category, whatever its frequency, because prominence multiplies effect.

Return valid JSON only:
{
  "persona_id": "${persona_id}",
  "status": "PASS" or "ISSUES_FOUND",
  "blind_comprehension": {
    "core_claim": "1-2 sentences in your own words",
    "inferred_argument_or_steps": ["ordered chain of claims or steps"],
    "inferred_limits_and_conditions": ["boundaries or caveats noticed"],
    "uncertain_or_ambiguous_points": ["anything you had to guess"]
  },
  "issues": [
    {
      "severity": "Blocker" | "Friction" | "Nitpick",
      "category": "Comprehension" | "Floor_Violation" | "Ceiling_Jump" | "Zoom_Whiplash" | "Logical_Spine" | "Prerequisite_Order" | "Domain_Rigor" | "Cognitive_Load" | "Epistemic_Precision" | "Duplicate_Home" | "Double_Introduction" | "Detached_Qualification" | "Provenance_First" | "Heading_Fragment_Opening" | "Patch_Seam" | "Out_Of_Scope_Detail" | "Notable_Despite_Rule",
      "quote": "short exact quote",
      "problem": "concrete description of the stall or comprehension failure"
    }
  ]
}

In addition to the JSON fields above, the returned JSON must include two further fields: "other_friction": a list of any further points of friction you met that fit no category above, each stated in one line in your own words (empty where there are none); and "stop_point": the point in the document where you stopped, erred, or would have stopped reading, quoted or located precisely, or null where you read to the end without stopping.

If zero Blockers and zero Friction items exist for your persona, set status to "PASS" and leave "issues" empty.

Severity definitions:
- Blocker: would cause a technical error, misreading of a limit/result, missed requirement, or abandonment.
- Friction: slows comprehension, shifts assumed knowledge noticeably, or breaks paragraph-to-paragraph causal flow.
- Nitpick: minor wording preference.

Accretion severity: a Duplicate_Home or Detached_Qualification finding in front matter is at least Friction, and is a Blocker where the two statements differ in a qualifier, a number, or a scope a reader could act on. A Provenance_First finding is a Blocker where the operation of the subject is not stated in the opening at all.

DOCUMENT:
${draft}
