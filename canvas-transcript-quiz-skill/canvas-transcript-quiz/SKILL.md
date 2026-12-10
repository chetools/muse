---
name: canvas-transcript-quiz
description: Interactively convert a lecture transcript (.txt, .srt, .vtt, or pasted text) into a Canvas Classic Quiz for Canvas Exam Gate v1.2, using fully deterministic, automatically graded question types only by default, with standing default settings (graded assignment, one attempt, results always hidden, blank time limit, shuffled answers, correct answers not shown, not one question at a time, questions not locked after answering), robustly formatted LaTeX equations and diagrams in both question stems and answer choices, and general multimedia assets (images, audio, video, PDF/CSV reference sheets) delivered as a single .yaml file when the quiz is fully self-contained or as a .zip bundle whenever it references any external file.
---

# Canvas Transcript-to-Quiz Generator (Muse Wonder Skill)

Convert raw or cleaned lecture transcripts into ready-to-push **Canvas Classic Quizzes** for `canvas-exam-gate` v1.2, with interactive instructor guidance and rock-solid Canvas-safe equations and diagrams everywhere (stems, choices, matching items, and feedback). The deliverable is a single YAML file when the quiz is fully self-contained, or a single `.zip` bundle when the quiz references any external multimedia asset (see the Packaging Rule in Step 3).

## Interactive 4-Step Workflow

### Step 1: Ingest & Map the Transcript
1. Read the provided transcript (`.txt`, `.srt`, `.vtt`, or pasted text). Strip SRT/VTT sequence numbers and timestamps when quoting, while mentally grouping the lecture into **10–15 minute topical blocks**.
2. Silently clean obvious speech-to-text errors (e.g., *"car not cycle"* → Carnot cycle, *"fee gassity"* → fugacity, *"navier stokes"* → Navier–Stokes) using context from the surrounding derivation.
3. Present a concise **Topical Map** (3–6 bulleted segments) listing the core concepts, equations, and diagrams covered in the transcript.

### Step 2: Gather Instructor Guidance (Interactive)
Before writing the YAML, ask the instructor concisely for their preferences (and offer sensible defaults they can accept with a single "go ahead"):
- **Question count** (default: 5–8 questions). The quiz settings and question-type restriction below are standing defaults, not per-quiz choices: apply them unless the instructor explicitly overrides one for a named quiz.
- **Question types — fully deterministic only (standing default).** Use only question types whose correct answer is certain and graded automatically by Canvas, with no numerical answer and no exact-text matching: `multiple_choice_question`, `multiple_answers_question`, `true_false_question`, `matching_question`, `multiple_dropdowns_question`. Do NOT use `numerical_question`, `calculated_question`, `short_answer_question`, `fill_in_multiple_blanks_question`, `essay_question`, or `file_upload_question` unless the instructor explicitly asks for one of them by name. `text_only_question` is not a question: it may be used only as a points-free separator.
- **Cognitive focus / Bloom's mix** (e.g., conceptual traps vs. quick calculations vs. reading P–v / T–s / process diagrams).
- **Topics to emphasize or skip** from the Topical Map.
- **Diagram budget** (which questions or answer choices should include an inline SVG diagram—e.g., cycle plots, control-volume schematics, phase envelopes, sign-convention sketches).

If the instructor already specified these constraints in their prompt, skip redundant questions and proceed directly to Step 3.

### Step 3: Author the Canvas-Safe YAML Quiz
Generate a single valid YAML file following `references/yaml-schema.md` and **strictly obeying every Canvas Math & Diagram Rule below** (full details in `references/canvas-math-and-diagrams.md`).

#### Default Quiz Settings (standing)
Every generated quiz carries these settings unless the instructor explicitly overrides one for a named quiz:
```yaml
quiz_type: assignment          # a graded quiz assignment
# time_limit: omitted          # blank time limit (untimed)
shuffle_answers: true          # shuffle the answers
show_correct_answers: false    # do not show correct answers
one_question_at_a_time: false  # not one question at a time
cant_go_back: false            # do not lock questions after answering
allowed_attempts: 1            # only one attempt
hide_results: always           # always hide the results
```
Write the settings into the YAML exactly in this form: `time_limit` is left out entirely (a blank time limit), never set to `0` or a number by default.

#### Packaging Rule (.zip vs. .yaml) — Canvas Exam Gate v1.2
- **Fully self-contained quiz → single `.yaml` file.** A quiz is self-contained when every diagram is an inline `diagram_svg` block and no question or choice references an external file. Deliver the `.yaml` alone; it validates when pasted or loaded on its own.
- **Any external file reference → single `.zip` bundle.** Whenever a generated quiz references ANY external file — PNG/JPG/WebP/SVG images, MP3/WAV/M4A audio, MP4/WebM video, or PDF/CSV reference sheets/tables — package the deliverable as one `.zip` bundle named `<quiz_slug>.zip`, with exactly this layout:
  ```text
  <quiz_slug>.zip
  ├── quiz.yaml
  └── assets/
      ├── diagram_1.png
      ├── clip.mp3
      └── steam_table.pdf
  ```
  The quiz file inside the bundle is always named `quiz.yaml` (not `<quiz_slug>.yaml`), and every asset sits directly under `assets/` — no deeper folders, no other files at the bundle root.
- **Reference every asset by its bundle-relative path.** In the YAML, write each external reference exactly as `assets/<filename>`:
  - `image: assets/diagram_1.png` — a PNG, JPG, WebP, or SVG image file in a stem or a choice (the file form of a diagram; prefer inline `diagram_svg` when the diagram is authored as SVG and no bundle is otherwise needed).
  - `audio: assets/clip.mp3` — an MP3, WAV, or M4A audio clip in a stem or a choice (e.g., a spoken prompt, a pronunciation, a recorded explanation to respond to).
  - `video: assets/clip.mp4` — an MP4 or WebM video clip in a stem or a choice (e.g., a demonstration or an apparatus in operation).
  - `file: assets/steam_table.pdf` — a PDF or CSV reference sheet or data table the question depends on (e.g., steam tables, a property table, a data set to read values from).
  Asset fields sit on the question object, or inside a choice object for a per-choice asset, alongside `diagram_alt:` for images and video (alt text / a one-line description of the asset's content for accessibility and for the instructor's check).
- **Never reference an asset by an absolute path, a `../` path, or a URL.** The gate resolves `assets/...` paths against the bundle (for a bundle) or against its own `quizzes/` folder (for a bare `.yaml`); a path that only resolves on the author's machine fails validation at import, as a bare `images/...` reference does when the YAML is pasted.
- **Decide the packaging before delivery, and state it.** Count the external references when authoring: zero references, deliver `.yaml`; one or more, build the `.zip`, then verify the bundle (Step 4) before handing it over.

#### Mandatory Canvas-Safe Math Rules (Stems, Choices, & Feedback)
1. **ALWAYS use YAML literal block scalars (`|-`) for any field containing LaTeX.**
   - **Never** put LaTeX inside YAML double quotes (`"..."`). YAML double-quoted strings interpret `\f` (`\frac`), `\t` (`\theta`, `\tau`, `\text`), `\r` (`\rho`), `\b` (`\beta`), and `\n` (`\nabla`, `\nu`) as ASCII control characters and silently corrupt equations!
   - Always write:
     ```yaml
     stem: |-
       Calculate \(\eta = 1 - \frac{T_C}{T_H}\) when \(T_C \lt T_H\).
     ```
2. **ALWAYS use `\(...\)` (inline) and `\[...\]` (display) — NEVER `$...$` or `$$...$$`.**
   - Canvas Classic Quizzes disables single-dollar `$` MathJax delimiters by default.
3. **NEVER write raw `<` or `>` inside LaTeX.**
   - Canvas's HTML sanitizer treats `<` inside HTML as the start of an HTML tag and **deletes everything after it**!
   - Always write `\lt ` instead of `<`, `\gt ` instead of `>`, `\le ` instead of `<=`, and `\ge ` instead of `>=`.
4. **Stick to standard MathJax/TeX commands supported out-of-the-box by Canvas.**
   - Canvas does **not** load `mhchem` (`\ce{...}`) or `siunitx` (`\SI{...}{...}`).
   - Write chemical formulas with `\text{H}_2\text{O}`, `\text{CO}_2`, `\text{N}_2`.
   - Write units with `\text{ kJ/kg}`, `\text{ K}`, `\text{ Pa}\cdot\text{s}`.
5. **Equations in Answer Choices:**
   - Use object syntax (`- text: |-`) for every choice containing math so `canvas-exam-gate` automatically sends it in Canvas's `answer_html` field (plus a plain-text fallback in `answer_text`).
   - Keep all 4 distractors parallel in length, algebraic structure, and notation so students cannot guess the right answer by formatting cues.

#### Mandatory Canvas-Safe Diagram Rules (Stems AND Choices)
Canvas Classic Quizzes strips raw inline `<svg>` tags during HTML sanitization. `canvas-exam-gate` solves this automatically by rasterizing `diagram_svg` blocks to crisp 2× PNGs and uploading them to Canvas Files before embedding them as `<img>` tags in `question_text` OR `answer_html`.
1. **To place a diagram in a question stem:** add `diagram_alt:` and `diagram_svg: |-` on the question object (or `image: assets/diagram_1.png` for an image file — which makes the quiz a `.zip` bundle under the Packaging Rule).
2. **To place a diagram inside an answer choice:** add `diagram_alt:` and `diagram_svg: |-` (or `image: assets/choice_a.png`) directly inside that choice object!
3. **Every `diagram_svg` MUST be 100% self-contained:**
   - Include `xmlns="http://www.w3.org/2000/svg"`, explicit `viewBox`, `width`, and `height`.
   - Start with an explicit white background `<rect width="..." height="..." fill="#ffffff"/>` (transparent SVGs become unreadable in dark-mode or SEB overlays).
   - Use only standard system fonts (`font-family="Arial, Helvetica, sans-serif"`), inline SVG attributes (`stroke`, `fill`, `font-size`), high-contrast colors (`#0f172a`, `#1d4ed8`, `#b91c1c`, `#047857`), and **no** `<style>` blocks, external URLs, `<foreignObject>`, or `<script>` tags.
   - Keep text labels clean and non-overlapping (avoid raw LaTeX inside SVG `<text>`; use Unicode symbols like `Δ`, `η`, `ρ`, `θ`, `≤`, `→` and `<tspan dy="4" font-size="11">sub</tspan>` for subscripts).
4. **Always include `source_quote:`** on every question with the exact (or lightly cleaned) transcript excerpt so the instructor can verify fidelity in 10 seconds.

### Step 4: Pre-Output Self-Audit
Before handing the YAML to the instructor, verify every single item:
- [ ] Zero double-quoted YAML strings containing `\`. All math fields use `|-`.
- [ ] Zero raw `$...$` or `$$...$$` math delimiters anywhere in stems, choices, or feedback.
- [ ] Zero raw `<` or `>` inside `\(...\)` or `\[...\]` (all replaced by `\lt `, `\gt `, `\le `, `\ge `).
- [ ] Zero `\ce{}` or `\SI{}` commands.
- [ ] Every `diagram_svg` has `xmlns`, `viewBox`, `width`, `height`, white background `<rect>`, and no `<foreignObject>`.
- [ ] Every MCQ/multi-answer question has parallel, plausible distractors and a clear `correct: true` or `correct_index`.
- [ ] Numerical questions specify `margin` (or `start`/`end` range) appropriate for rounding tolerance.
- [ ] Quiz settings match the standing defaults, or a named instructor override: `quiz_type: assignment`, no `time_limit` key, `shuffle_answers: true`, `show_correct_answers: false`, `one_question_at_a_time: false`, `cant_go_back: false`, `allowed_attempts: 1`, `hide_results: always`.
- [ ] Every question is of a fully deterministic type (`multiple_choice_question`, `multiple_answers_question`, `true_false_question`, `matching_question`, `multiple_dropdowns_question`), apart from points-free `text_only_question` separators; no numerical, calculated, exact-text, essay, or file-upload questions unless the instructor explicitly asked for one by name.
- [ ] Every question includes `source_quote` grounded in the lecture transcript.
- [ ] Packaging matches the references: a quiz with zero external file references is delivered as a single `.yaml`; a quiz with one or more is delivered as `<quiz_slug>.zip` containing exactly `quiz.yaml` at the root and every referenced asset under `assets/`, with nothing else in the bundle.
- [ ] Every external reference in the YAML (`image:`, `audio:`, `video:`, `file:`) is written as `assets/<filename>` — no absolute paths, no `../`, no URLs — and every referenced file is present in the bundle under that exact name, spelled identically (case included).
- [ ] Every asset in the bundle is referenced by the quiz (no orphan files), each asset opens as the format its extension claims, and every image or video asset carries a `diagram_alt:` description.

## Bundled References
- `references/yaml-schema.md` — Full YAML templates for all 12 Canvas Classic Quiz question types and quiz settings, the multimedia asset fields (`image:`, `audio:`, `video:`, `file:`), and the `.zip` bundle layout for Canvas Exam Gate v1.2.
- `references/canvas-math-and-diagrams.md` — Deep technical guide to Canvas Classic Quizzes LaTeX, HTML sanitization, diagram embedding in stems and choices, and multimedia asset authoring and packaging.
