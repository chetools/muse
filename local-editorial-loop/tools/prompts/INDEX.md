# Prompt index: mapping from the former prompt set to the six roles

Every prompt text for the loop lives in this directory and nowhere else. The runner, `tools/run_loop.py`, loads each file at runtime. The former package carried more named prompts than this skill has roles. The table below states where each former prompt now belongs.

| Former prompt file | Role |
| --- | --- |
| `blind_reader.md` | 1. Blind Audience Reader |
| `discovery_reader.md` | 1. Blind Audience Reader (absorbed; no separate role) |
| `closed_book_probe.md` | 1. Blind Audience Reader (probe instrument) |
| `depth_reader.md` | 1. Blind Audience Reader (Depth Pass instrument) |
| `point_in_text.md` | 1. Blind Audience Reader (comprehension-gate instrument) |
| `ledger_extraction.md` | 2. Rigor and Consistency Reader (builds its evidence base) |
| `self_consistency.md` | 2. Rigor and Consistency Reader |
| `prosecution.md` | 2. Rigor and Consistency Reader |
| `defence.md` | 2. Rigor and Consistency Reader (folded in; not a separate role) |
| `ledger_brief.md` | 2. Rigor and Consistency Reader (variant brief; not a separate role) |
| `taxonomy_axis_ledger_brief.md` | 2. Rigor and Consistency Reader (variant brief; not a separate role) |
| `scan_reader.md` | 3. Economy and Structure Reader |
| `voice_economy.md` | 3. Economy and Structure Reader |
| `triage_editor.md` | 4. Triage Editor |
| `fresh_writer.md` | 5. Fresh Writer |
| `final_aicheck.md` | 5. Fresh Writer (final check pass) |
| `final_prose_read.md` | 5. Fresh Writer (final prose read) |
| `regression_verifier.md` | 6. Deterministic Gate and Regression Verifier |

One former prompt has no file here. The retired tightening-challenger prompt was deleted outright, and its longest-passage tightening duty is held by the Voice and Economy text inside `voice_economy.md`.
