# Muse Repository Guidelines

@[Living Project State](./STATE.md)

## Standing Repo Invariants
- Follow [AGENTS.md](./AGENTS.md) for single-directory ownership, \`HANDOFF.md\` claims, explicit-path staging (\`git add -- <dir>/\`), and rebase-before-push discipline.
- **Public Cleanliness:** Zero ChemCAD vendor strings and zero em-dashes in public HTML, docs, or \`.wasm\` outputs.
- **Verification Gate:** Run \`build_page.py\`, \`verify_page.py\`, \`test_explorer_model.py\`, and \`ux_audit_phase1.py\` using \`~/.cache/methanol-venv/bin/python\` before deploying \`methanol-synthesis-plant-chetools.pages.dev\`.
