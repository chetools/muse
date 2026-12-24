// Interactive hover/tap glossary portal. One fixed element on
// document.body at z-index 320, above scrollable containers and the
// modal, so entries never clip. Entries carry three fields:
// definition, plant location / economic boundary, and operational
// significance. Field text arrives as compiled HTML from the module
// Markdown sources (see eo_stage_gate.py --stage 1); built-in
// entries registered from app.js are plain text and render the same.
const registry = {};
let portal = null;
let anchor = null;
let pinnedOpen = false;

const esc = s => String(s).replace(/[&<>"]/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function registerGlossary(entries) {
  for (const [term, entry] of Object.entries(entries || {})) {
    registry[term] = {
      definition: entry.definition || "",
      location: entry.location || "",
      significance: entry.significance || "",
    };
  }
  return Object.keys(registry);
}

export function glossaryTerms() {
  return Object.keys(registry);
}

export function hideGlossary() {
  if (portal) portal.hidden = true;
  anchor = null;
  pinnedOpen = false;
}

function showGlossary(el, pinned) {
  const term = el.dataset.glossary;
  const entry = registry[term];
  if (!entry || !portal) return;
  anchor = el;
  pinnedOpen = !!pinned;
  portal.innerHTML =
    '<button class="g-close" type="button" ' +
    'aria-label="Close definition">&times;</button>' +
    "<h3>" + esc(term) + "</h3>" +
    '<p class="g-field"><span class="g-name">Definition</span>' +
    entry.definition + "</p>" +
    '<p class="g-field"><span class="g-name">Plant location / ' +
    "economic boundary</span>" + entry.location + "</p>" +
    '<p class="g-field"><span class="g-name">Operational ' +
    "significance</span>" + entry.significance + "</p>";
  portal.hidden = false;
  const r = el.getBoundingClientRect();
  const w = portal.offsetWidth;
  const h = portal.offsetHeight;
  const left = Math.min(Math.max(12, r.left),
    window.innerWidth - w - 12);
  let top = r.bottom + 8;
  if (top + h > window.innerHeight - 12) {
    top = Math.max(12, r.top - h - 8);
  }
  portal.style.left = left + "px";
  portal.style.top = top + "px";
  portal.querySelector(".g-close")
    .addEventListener("click", hideGlossary);
}

export function initGlossary() {
  if (portal) return portal;
  portal = document.createElement("div");
  portal.className = "glossary-portal";
  portal.id = "glossary-tooltip";
  portal.setAttribute("role", "tooltip");
  portal.hidden = true;
  document.body.appendChild(portal);
  document.addEventListener("mouseover", event => {
    const el = event.target.closest("[data-glossary]");
    if (el && window.matchMedia("(hover: hover)").matches &&
        anchor !== el) {
      showGlossary(el, false);
    }
  });
  document.addEventListener("mouseout", event => {
    const el = event.target.closest("[data-glossary]");
    if (el && !pinnedOpen && anchor === el &&
        !el.contains(event.relatedTarget)) {
      hideGlossary();
    }
  });
  document.addEventListener("focusin", event => {
    const el = event.target.closest("[data-glossary]");
    if (el) showGlossary(el, false);
  });
  document.addEventListener("click", event => {
    const el = event.target.closest("[data-glossary]");
    if (el) {
      event.preventDefault();
      if (anchor === el && pinnedOpen) hideGlossary();
      else showGlossary(el, true);
      return;
    }
    if (!event.target.closest("#glossary-tooltip") && pinnedOpen) {
      hideGlossary();
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && portal && !portal.hidden) {
      hideGlossary();
    }
  });
  window.addEventListener("resize", hideGlossary);
  // A hover tooltip anchored to a scrolled-away term is an orphan
  // overlay; hide on scroll unless pinned open by click.
  window.addEventListener("scroll", () => {
    if (!pinnedOpen) hideGlossary();
  }, { passive: true, capture: true });
  window.EOGlossary = { register: registerGlossary, registry,
                        show: showGlossary, hide: hideGlossary };
  return portal;
}
