// Equipment glyph library lands in Stage 6; until then the
// flowsheet draws its existing unit boxes through these
// pass-through helpers.
export const UNIT_TAGS = {};
export function auxKind() { return 'exchanger'; }
export function glyphSvg(kind, geo) {
  return '<rect class="glyph-box" x="' + geo.x +
    '" y="' + geo.y + '" width="' + geo.w +
    '" height="' + geo.h + '" rx="8"/>';
}
export function unitGlyphSvg(uid, geo) {
  return '<rect class="unit-box" x="' + geo.x +
    '" y="' + geo.y + '" width="' + geo.w +
    '" height="' + geo.h + '" rx="10"/>';
}
export function pinBadge() { return ''; }
