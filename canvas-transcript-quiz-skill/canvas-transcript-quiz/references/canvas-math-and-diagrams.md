# Canvas Classic Quizzes: Math & Diagram Authoring Reference

Why do equations and diagrams break when pushed to Canvas Classic Quizzes via API? Every failure traces back to one of **six concrete traps**. Follow this guide to avoid all six.

---

## Trap 1: YAML Double-Quoted Strings Corrupt Backslashes

In YAML, double-quoted strings (`"..."`) interpret escape sequences:
- `\frac` → ASCII Form Feed (`\x0c`) + `rac`
- `\theta`, `\tau`, `\text` → ASCII Tab (`\t`) + `heta`, `au`, `ext`
- `\rho` → ASCII Carriage Return (`\r`) + `ho`
- `\beta` → ASCII Backspace (`\x08`) + `eta`
- `\nabla`, `\nu` → Newline (`\n`) + `abla`, `u`

**Wrong:**
```yaml
stem: "Find \(\frac{\Delta h}{\rho}\) for \(\theta = 30^\circ\)."
```

**Correct (always use literal block scalar `|-`):**
```yaml
stem: |-
  Find \(\frac{\Delta h}{\rho}\) for \(\theta = 30^\circ\).
```

---

## Trap 2: Raw `$...$` Delimiters Do Not Render in Canvas Classic Quizzes

Canvas Classic Quizzes configures MathJax to ignore `$...$` so currency values like `$50` do not trigger math mode.

**Wrong:**
```yaml
stem: |-
  If $T_H = 600\text{ K}$ and $$w = q_H - q_C$$, find $\eta$.
```

**Correct:**
```yaml
stem: |-
  If \(T_H = 600\text{ K}\) and \[w = q_H - q_C\] find \(\eta\).
```

---

## Trap 3: Canvas's HTML Sanitizer Eats Raw `<` and `>` Inside LaTeX

Canvas runs every `question_text` and `answer_html` through an HTML sanitizer before saving. If a LaTeX expression contains `0 < x < 1`, the sanitizer interprets `< x <` as a malformed HTML tag and **deletes it**.

**Wrong:**
```yaml
stem: |-
  Which condition holds when \(0 < \eta < 1\) and \(s_2 >= s_1\)?
```

**Correct:**
```yaml
stem: |-
  Which condition holds when \(0 \lt \eta \lt 1\) and \(s_2 \ge s_1\)?
```

Use:
- `\lt ` for `<`
- `\gt ` for `>`
- `\le ` for `<=`
- `\ge ` for `>=`
- `\ne ` for `!=`

---

## Trap 4: Unsupported LaTeX Packages (`mhchem`, `siunitx`)

Canvas Classic Quizzes loads core MathJax TeX/AMS only. Do **not** use `\ce{...}` or `\SI{...}{...}`.

- Chemical species: `\text{H}_2\text{O}`, `\text{CO}_2(g)`, `\text{CH}_4 + 2\text{O}_2 \rightarrow \text{CO}_2 + 2\text{H}_2\text{O}`
- Units: `4.184\text{ kJ/(kg}\cdot\text{K)}`, `101.325\text{ kPa}`
- Subscripts that are words: `T_{\text{sat}}`, `w_{\text{shaft}}`, `\dot{S}_{\text{gen}}`

---

## Trap 5: Equations & Diagrams Inside Answer Choices

In Canvas's API, `answer_text` is plain text — any HTML or `<img>` tag placed in `answer_text` is escaped or stripped. Rich answer choices MUST go in `answer_html` (with a plain fallback in `answer_text`).

`canvas-exam-gate` handles this automatically whenever you format choices using object syntax:

### Example A: Equations in Choices
```yaml
choices:
  - text: |-
      \(\Delta s = c_p \ln\left(\frac{T_2}{T_1}\right) - R \ln\left(\frac{P_2}{P_1}\right)\)
    correct: true
  - text: |-
      \(\Delta s = c_v \ln\left(\frac{T_2}{T_1}\right) - R \ln\left(\frac{P_2}{P_1}\right)\)
  - text: |-
      \(\Delta s = c_p \ln\left(\frac{T_2}{T_1}\right) + R \ln\left(\frac{P_2}{P_1}\right)\)
  - text: |-
      \(\Delta s = c_p (T_2 - T_1) - R (P_2 - P_1)\)
```

### Example B: Diagrams in Choices (e.g., "Which P–v curve matches an isothermal expansion?")
```yaml
choices:
  - text: |-
      Curve A (hyperbolic \(Pv = \text{const}\))
    diagram_alt: "P-v diagram showing downward concave hyperbola"
    diagram_svg: |-
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 150" width="220" height="150">
        <rect width="220" height="150" fill="#ffffff"/>
        <line x1="30" y1="125" x2="200" y2="125" stroke="#0f172a" stroke-width="2"/>
        <line x1="30" y1="125" x2="30" y2="15" stroke="#0f172a" stroke-width="2"/>
        <path d="M 55 30 Q 95 95 185 110" fill="none" stroke="#1d4ed8" stroke-width="3"/>
        <text x="192" y="142" font-family="Arial, sans-serif" font-size="13" font-style="italic">v</text>
        <text x="12" y="24" font-family="Arial, sans-serif" font-size="13" font-style="italic">P</text>
      </svg>
    correct: true
  - text: |-
      Curve B (vertical isochoric line)
    diagram_alt: "P-v diagram showing vertical line"
    diagram_svg: |-
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 150" width="220" height="150">
        <rect width="220" height="150" fill="#ffffff"/>
        <line x1="30" y1="125" x2="200" y2="125" stroke="#0f172a" stroke-width="2"/>
        <line x1="30" y1="125" x2="30" y2="15" stroke="#0f172a" stroke-width="2"/>
        <line x1="105" y1="30" x2="105" y2="110" stroke="#1d4ed8" stroke-width="3"/>
        <text x="192" y="142" font-family="Arial, sans-serif" font-size="13" font-style="italic">v</text>
        <text x="12" y="24" font-family="Arial, sans-serif" font-size="13" font-style="italic">P</text>
      </svg>
```

### Example C: Local PNG Image in Stem or Choice
An image file makes the quiz a `.zip` bundle (see Trap 6 below). Place the PNG under `assets/` in the bundle and reference it by its bundle-relative path:
```yaml
stem: |-
  Use the distillation column schematic below to identify the pinch point.
image: assets/mccabe_thiele.png
diagram_alt: "McCabe-Thiele diagram with operating lines and equilibrium curve"
```

---

## Trap 6: External Files Referenced From a Bare YAML (Canvas Exam Gate v1.2)

A bare `.yaml` carries no files with it. Any reference to an external file — an image, an audio or video clip, a PDF or CSV reference sheet — resolves at import time against the gate's own folders, not against the folder the YAML was authored in, and validation fails with "Referenced image not found" (and likewise for the other media fields). The fix is packaging, not path repair:

1. **One or more external references → deliver a `.zip` bundle** named `<quiz_slug>.zip` containing exactly `quiz.yaml` at the root and every asset directly under `assets/`:
   ```text
   <quiz_slug>.zip
   ├── quiz.yaml
   └── assets/
       ├── diagram_1.png
       ├── clip.mp3
       └── steam_table.pdf
   ```
2. **Reference each asset in the YAML as `assets/<filename>`** through the field for its kind: `image:` (PNG, JPG, WebP, SVG), `audio:` (MP3, WAV, M4A), `video:` (MP4, WebM), `file:` (PDF, CSV reference sheets and data tables). The fields sit on the question object, or inside a choice object for a per-choice asset. Never use an absolute path, a `../` path, a bare `images/...` path, or a URL.
3. **Zero external references → deliver the single `.yaml`.** Inline `diagram_svg` blocks travel inside the YAML, so a quiz whose diagrams are all inline SVG is self-contained and needs no bundle. Prefer inline SVG for authored diagrams when no other asset forces a bundle; use an `image:` file for photographs, screenshots, and diagrams that already exist as files.
4. **Verify the bundle before delivery.** List the `.zip` contents and check: `quiz.yaml` at the root; every `image:` / `audio:` / `video:` / `file:` value in the YAML names a file present under `assets/` with identical spelling and case; no asset in the bundle is unreferenced; each asset opens as the format its extension claims (check the file header, not just the name); every image and video carries a `diagram_alt:` description.

### Multimedia authoring notes
- **Images (PNG, JPG, WebP, SVG files):** the same legibility rules as inline SVG — light background, high contrast, labels that do not overlap. A photographic image needs no white rectangle, but its `diagram_alt:` must state what the question asks the student to read from it.
- **Audio (MP3, WAV, M4A):** the clip is part of the question's evidence. State in the stem what to listen for, keep the clip to the passage the question depends on, and never make a question depend on audio quality the format cannot carry (a WAV for a sound-discrimination question, a compressed format only for speech).
- **Video (MP4, WebM):** state in the stem what to watch for and, where the moment matters, the time in the clip at which it occurs. Pair with `diagram_alt:` describing the clip's content and the relevant moment.
- **Reference sheets and tables (PDF, CSV):** name the sheet in the stem (e.g., "the steam table in the attached PDF"), and state which table or column of it the question uses, so the student is not searching the whole file. A value a question depends on must be present in the sheet as delivered — verify it in the bundled file, not in a fuller source the student will not see.

## SVG Authoring Checklist (For Crisp 2× PNG Rasterization)
1. Always include `xmlns="http://www.w3.org/2000/svg"`, `viewBox="0 0 W H"`, `width="W"`, `height="H"`.
2. Always include `<rect width="W" height="H" fill="#ffffff"/>` as the first element.
3. Keep diagrams compact: `400–560 px` wide for stems, `200–280 px` wide for choices.
4. Use inline SVG attributes (`stroke`, `fill`, `font-family="Arial, sans-serif"`, `font-size`) — never `<style>` or `<foreignObject>`.
5. Use Unicode math characters (`Δ`, `η`, `ρ`, `θ`, `∞`, `→`, `≤`, `≥`) inside SVG `<text>` elements instead of raw LaTeX.
