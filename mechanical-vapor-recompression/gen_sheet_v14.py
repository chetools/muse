"""Generate sheet.svg for the MVR evaporator page (v14 layout).

v19 addition: the trim cooler E-103 stands on the compressed
vapour lane (stream 4 ends at its inlet, stream 8 leaves it for
the heating element). Its duty and the vapour temperature after
it are model outputs (q_cool_kw, t_element_in_c from
python/balance.py), computed in this builder like every other
model value; the cooler rejects the recompression loop's surplus
heat to cooling water, which is what makes the title block's
"balance closes" true of the energy balance as well as the mass
balance.

Value provenance (corrected at v14 under the PFD iterative loop;
the v13 docstring claimed all values came from the model, which
was not true of the code): every displayed value that the model
states is computed here from python/balance.py at the design
basis. The two preheater terminal values the model does not state
-- the feed arrival temperature and the condensate outlet
temperature -- are computed in this builder from the stated
energy balance at a specific heat capacity cp of 4.18 kJ/(kg K)
for both streams, and the builder asserts that both end
approaches of the preheater are positive before it writes the
sheet. The v13 sheet displayed 75 degC and 63 degC for those two
values, a pair whose cold-end approach is -12 K; the loop's
decision log (in the run record) carries the correction.

Layout (v4, drawn for zero crossings): equipment is placed so
every stream routes orthogonally without crossing any other.
Feed train on the left at mid height; evaporator centre;
compressor top right; compressed vapour down the right side to
the heating element; condensate out of the heating element on a right-side
lane down to a bottom perimeter lane (y = 620) that returns to
the preheater from below; concentrate out on its own lane
(y = 580) that ends before the condensate lane's vertical;
condensate out of the preheater on a left-bottom terminal lane
(y = 600). The pump discharges from its side port so the feed
reaches the preheater in two bends. Stream geometry is
recorded in sheet_geometry.json for the mechanical crossing,
bend and spacing checks in verify_sheet.py.
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE / "python"))
from balance import run_model  # noqa: E402

r = run_model()

# Preheater E-101 terminal values (not model outputs; see the
# docstring). T_FEED_IN_C is the design-basis feed arrival
# temperature in degC. CP_KJ_KG_K is the specific heat capacity
# in kJ/(kg K), taken as the same for the feed and the condensate.
# The condensate temperature drop follows from the energy balance
# at equal cp: (feed flow / condensate flow) times the feed
# temperature rise. Both end approaches are asserted positive.
T_FEED_IN_C = 79.0
CP_KJ_KG_K = 4.18
_dT_cond = (r["feed_kg_h"] / r["condensate_kg_h"]) * (
    r["t_evap_c"] - T_FEED_IN_C)
T_COND_OUT_C = r["t_cond_c"] - _dT_cond
assert T_COND_OUT_C - T_FEED_IN_C > 0, "E-101 cold-end approach <= 0"
assert r["t_cond_c"] - r["t_evap_c"] > 0, "E-101 hot-end approach <= 0"
Q_PRE_KW = (r["feed_kg_h"] * CP_KJ_KG_K
            * (r["t_evap_c"] - T_FEED_IN_C) / 3600.0)

E = []  # svg elements
STREAMS = {}  # stream number -> [(x, y), ...] polyline points
JUNCTIONS = []  # genuine junction points (x, y)


def seg(x1, y1, x2, y2, w=2, dash=""):
    E.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" '
             f'stroke="#1b1b1b" stroke-width="{w}"{dash}/>')


def stream(n, pts, dash=""):
    """Draw one stream as an orthogonal polyline; record geometry."""
    STREAMS[str(n)] = pts
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        assert x1 == x2 or y1 == y2, f"stream {n} not orthogonal"
        seg(x1, y1, x2, y2, 2, dash)


def arrow(x, y, rot=0):
    E.append(f'<path d="M {x} {y} l -9 -4.5 v 9 z" fill="#1b1b1b" '
             f'transform="rotate({rot} {x} {y})"/>')


def text(x, y, s, size=13, anchor="middle", weight="normal"):
    E.append(f'<text x="{x}" y="{y}" font-size="{size}" '
             f'font-family="system-ui,sans-serif" '
             f'font-weight="{weight}" text-anchor="{anchor}">{s}</text>')


def tag(x, y, s):
    text(x, y, s, 12, weight="bold")


def stream_no(x, y, n):
    E.append(f'<circle cx="{x}" cy="{y}" r="10" fill="#ffffff" '
             f'stroke="#0072B2" stroke-width="1.5"/>')
    text(x, y + 4, str(n), 11)


def junction(x, y):
    JUNCTIONS.append([x, y])
    E.append(f'<circle cx="{x}" cy="{y}" r="4" fill="#1b1b1b"/>')


# ---------------------------------------------------------------- equipment
# Feed tank TK-101 (left, mid height)
E.append('<rect x="50" y="300" width="110" height="110" fill="#f4f6f8" stroke="#1b1b1b" stroke-width="2"/>')
E.append('<path d="M 50 330 Q 80 318 105 330 T 160 330" fill="none" stroke="#0072B2" stroke-width="1.5"/>')
tag(105, 285, "TK-101 feed tank")
# Pump P-101 below the tank
E.append('<circle cx="105" cy="480" r="20" fill="#ffffff" stroke="#1b1b1b" stroke-width="2"/>')
E.append('<path d="M 92 492 L 105 468 L 118 492 z" fill="none" stroke="#1b1b1b" stroke-width="1.5"/>')
tag(105, 525, "P-101 feed pump")
# Preheater E-101: cold in left (250,360), cold out right (350,360),
# hot in bottom (330,390), hot out bottom (270,390)
E.append('<rect x="250" y="330" width="100" height="60" fill="#ffffff" stroke="#1b1b1b" stroke-width="2"/>')
E.append('<path d="M 262 342 L 338 378 M 262 378 L 338 342" stroke="#1b1b1b" stroke-width="1.2" fill="none"/>')
tag(300, 305, "E-101 condensate preheater")
# Evaporator E-102: body x 470-600, y 180-480, separator head above.
# Two colour families, used identically in the Fig. P3 cutaway:
# the heating side (compressed vapour and its condensate) is the
# warm tint #f6e3d3; the process side (feed liquid, film,
# generated vapour, concentrate) is the cool tint #cfe3f2.
E.append('<rect x="470" y="180" width="130" height="300" fill="#ffffff" stroke="#1b1b1b" stroke-width="2"/>')
E.append('<path d="M 470 180 A 65 40 0 0 1 600 180" fill="#f4f6f8" stroke="#1b1b1b" stroke-width="2"/>')
# Separator/sump space at the foot of the vessel (process side,
# cool tint): the mixture leaving the tube bottoms collects here
# and the concentrate leaves from it.
E.append('<rect x="470" y="430" width="130" height="50" fill="#cfe3f2" stroke="none"/>')
seg(470, 430, 490, 430, 1.2)
seg(580, 430, 600, 430, 1.2)
# Heating element: the shell space AROUND the tube bundle, inside
# the vessel (heating side, warm tint). Compressed vapour fills
# this space and condenses on the OUTER tube walls; the feed
# liquid is inside the tubes. The label sits in the shell's top
# band, above the tube tops.
E.append('<rect x="490" y="230" width="90" height="204" fill="#f6e3d3" stroke="#1b1b1b" stroke-width="1.5"/>')
text(533, 246, "heating element", 11)
for tx in (495, 520, 545, 570):
    # Each tube drawn as a channel: two walls with the process
    # side between them in the cool tint (the film on the inner
    # wall and the vapour core inside the tube), read against
    # the warm shell space around the bundle.
    E.append(f'<rect x="{tx - 3}" y="254" width="6" height="176" '
             f'fill="#cfe3f2" stroke="none"/>')
    seg(tx - 3, 254, tx - 3, 430, 1.2)
    seg(tx + 3, 254, tx + 3, 430, 1.2)
# Vapour path (annotation, dashed blue): vapour leaving the tube
# bottoms disengages in the separator space and rises beside the
# heating shell to the separator head. The right-hand riser is
# drawn in segments where the shell nozzles (stream 4 in,
# stream 5 out) cross its channel.
E.append('<line x1="482" y1="426" x2="482" y2="271" '
         'stroke="#0072B2" stroke-width="1.5" '
         'stroke-dasharray="5 4"/>')
E.append('<path d="M 482 262 l -4.5 9 h 9 z" fill="#0072B2"/>')
for ry1, ry2 in ((426, 406), (390, 348), (332, 271)):
    E.append(f'<line x1="588" y1="{ry1}" x2="588" y2="{ry2}" '
             f'stroke="#0072B2" stroke-width="1.5" '
             f'stroke-dasharray="5 4"/>')
E.append('<path d="M 588 262 l -4.5 9 h 9 z" fill="#0072B2"/>')
text(535, 198, "E-102 falling-film", 12, weight="bold")
text(535, 214, "evaporator", 12, weight="bold")
text(535, 170, "separator", 10)
# Demister: mesh pads across the two vapour riser channels at
# their entrances, at the foot of the bundle (y 418-426, on the
# dashed riser lines at x = 482 and x = 588, each pad spanning
# its channel between the vessel wall and the heating shell).
# The vapour disengages in the separator space at the bottom of
# the vessel and crosses a pad as it leaves that space and
# starts to rise beside the shell to the head. Label inside the
# bottom chamber, led to both pads.
for px in (472, 580):
    E.append(f'<rect x="{px}" y="418" width="18" height="8" '
             'fill="#ffffff" stroke="#1b1b1b" stroke-width="1.2"/>')
    for hx in range(px + 2, px + 16, 6):
        E.append(f'<line x1="{hx}" y1="426" x2="{hx + 4}" y2="418" '
                 f'stroke="#1b1b1b" stroke-width="0.7"/>')
        E.append(f'<line x1="{hx}" y1="418" x2="{hx + 4}" y2="426" '
                 f'stroke="#1b1b1b" stroke-width="0.7"/>')
E.append('<line x1="508" y1="464" x2="484" y2="430" '
         'stroke="#1b1b1b" stroke-width="1"/>')
E.append('<line x1="532" y1="464" x2="586" y2="430" '
         'stroke="#1b1b1b" stroke-width="1"/>')
text(515, 472, "demister", 10)
# Compressor K-101 (top right)
E.append('<circle cx="820" cy="215" r="40" fill="#f4f6f8" stroke="#1b1b1b" stroke-width="2"/>')
E.append('<path d="M 795 235 L 820 190 L 845 235" fill="none" stroke="#1b1b1b" stroke-width="1.5"/>')
tag(820, 285, "K-101 MVR compressor")
text(820, 305, "single-stage centrifugal", 11)

# ---------------------------------------------------------------- streams
# Tank to pump (unnumbered connector, part of stream 1 path to preheater)
seg(105, 410, 105, 460)
# Stream 1: pump side discharge -> right -> up lane x=200 -> preheater
stream(1, [(125, 480), (200, 480), (200, 360), (250, 360)])
arrow(242, 360)
stream_no(162, 480, 1)
text(165, 548, f"Feed {r['feed_kg_h']:,.0f} kg/h", 12)
# Stream 2: preheater cold out -> up lane x=390 -> evaporator at y=260
stream(2, [(350, 360), (390, 360), (390, 260), (470, 260)])
arrow(462, 260)
stream_no(390, 322, 2)
# Stream 3: separator head -> up -> right on lane y=110 -> compressor top
stream(3, [(565, 144), (565, 110), (820, 110), (820, 175)])
arrow(820, 165, 90)
stream_no(680, 110, 3)
text(750, 88, f"Vapour {r['m_evap_kg_h']:,.0f} kg/h, {r['t_evap_c']:.0f} °C, {r['p1_kpa']:.1f} kPa", 12)
# Stream 4: compressor discharge -> right -> down lane x=930 to
# the trim cooler E-103 (glyph on the lane at y 224-252, drawn
# after stream 8 below so its white body covers the lane line).
stream(4, [(860, 215), (930, 215), (930, 224)])
stream_no(895, 215, 4)
text(950, 364, f"{r['m_evap_kg_h']:,.0f} kg/h,", 11, anchor="start")
text(950, 380, f"{r['t_discharge_c']:.0f} °C, {r['p2_kpa']:.1f} kPa",
     11, anchor="start")
# Stream 8: trim cooler outlet -> down the lane -> left through
# the vessel wall into the heating element shell space, crossing
# the right riser channel as a nozzle. The start-up steam
# junction at (930, 315) stands on this stream.
stream(8, [(930, 252), (930, 340), (580, 340)])
arrow(612, 340, 180)
stream_no(930, 290, 8)
# Trim cooler E-103: exchanger glyph on the vapour lane, cooling
# water stubs on the left side (in above, out below; utility
# connectors, drawn as segments, not recorded streams). The
# right side carries the tag, so no stub is drawn there.
E.append('<rect x="916" y="224" width="28" height="28" fill="#ffffff" stroke="#1b1b1b" stroke-width="2"/>')
E.append('<path d="M 918 226 L 942 250 M 918 250 L 942 226" stroke="#1b1b1b" stroke-width="1.2" fill="none"/>')
seg(884, 232, 916, 232)
seg(884, 246, 916, 246)
arrow(908, 232)
arrow(886, 246, 180)
text(952, 244, "E-103 trim cooler", 12, anchor="start", weight="bold")
text(952, 260, f"{r['q_cool_kw']:.1f} kW to cooling water", 11,
     anchor="start")
# Stream 5: condensate from low in the heating element shell
# space -> out through the vessel wall -> right -> down lane
# x=800 (moved west from x=900 at v14; stream 6's terminal run
# ends at x=770, so the descent stays clear of it) -> bottom
# perimeter lane y=620 -> up into preheater hot side
stream(5, [(580, 398), (800, 398), (800, 620), (330, 620), (330, 390)])
arrow(330, 470, -90)
arrow(800, 510, 90)
arrow(560, 620, 180)
stream_no(750, 398, 5)
text(750, 383, f"Condensate {r['condensate_kg_h']:,.0f} kg/h", 12)
text(345, 430, "condensate in", 11, anchor="start")
# Stream 6: condensate out of the preheater hot side -> down
# lane x=270 -> left terminal. (At v13 this segment was
# unnumbered and stream 5's table row carried its condition;
# the loop's decision log carries the renumbering.)
stream(6, [(270, 390), (270, 600), (60, 600)])
arrow(72, 600, 180)
stream_no(165, 600, 6)
text(115, 625, "Condensate out", 12)
# Stream 7: concentrate from evaporator bottom -> lane y=580 -> right
stream(7, [(535, 480), (535, 580), (770, 580)])
arrow(760, 580)
stream_no(650, 580, 7)
text(650, 606, f"Concentrate {r['concentrate_kg_h']:,.0f} kg/h", 12)
# Non-condensable vent: off the top of the heating element
# shell space (580,240) -> out through the vessel wall to the
# right, crossing the riser channel as a nozzle
stream("vent", [(580, 240), (636, 240)])
arrow(628, 240, 0)
text(642, 232, "non-condensable", 11, anchor="start")
text(642, 248, "vent", 11, anchor="start")
# Start-up steam (dashed): right terminal -> junction on stream
# 4's vertical lane at (930, 315). (At v13 it joined at the bend
# (930, 340), collinear with stream 4's horizontal segment, so
# the compressor outlet first read as continuing east.)
stream("steam", [(1190, 315), (930, 315)], ' stroke-dasharray="6 4"')
junction(930, 315)
arrow(1000, 315, 180)
text(1190, 297, "start-up steam", 11, anchor="end")


# ---------------------------------------------------------------- furniture
# Title block (bottom right, below every lane)
E.append('<rect x="805" y="645" width="300" height="50" fill="#ffffff" stroke="#1b1b1b" stroke-width="1.5"/>')
text(955, 666, "Mechanical vapour recompression evaporator", 12, weight="bold")
text(955, 685, "Sample values at the design basis; balance closes", 11)
# Stream table (top left, clear of every stream)
def _fmt(v):
    return f"{v:,.0f}"


rows = [
    ("1", "Feed to preheater", _fmt(r["feed_kg_h"]),
     f"{T_FEED_IN_C:.0f}", "101"),
    ("2", "Feed to evaporator", _fmt(r["feed_kg_h"]),
     f"{r['t_evap_c']:.0f}", "101"),
    ("3", "Vapour to compressor", _fmt(r["m_evap_kg_h"]),
     f"{r['t_evap_c']:.0f}", f"{r['p1_kpa']:.1f}"),
    ("4", "Compressed vapour", _fmt(r["m_evap_kg_h"]),
     f"{r['t_discharge_c']:.0f}", f"{r['p2_kpa']:.1f}"),
    ("8", "Vapour to heating element", _fmt(r["m_evap_kg_h"]),
     f"{r['t_element_in_c']:.0f}", f"{r['p2_kpa']:.1f}"),
    ("5", "Condensate to preheater", _fmt(r["condensate_kg_h"]),
     f"{r['t_cond_c']:.0f}", f"{r['p2_kpa']:.1f}"),
    ("6", "Condensate out", _fmt(r["condensate_kg_h"]),
     f"{T_COND_OUT_C:.0f}", f"{r['p2_kpa']:.1f}"),
    ("7", "Concentrate out", _fmt(r["concentrate_kg_h"]),
     f"{r['t_evap_c']:.0f}", f"{r['p1_kpa']:.1f}"),
]
tx, ty = 60, 62
E.append(f'<rect x="{tx-10}" y="{ty-20}" width="370" height="{24*len(rows)+32}" fill="#ffffff" stroke="#1b1b1b" stroke-width="1"/>')
text(tx, ty, "Stream", 11, anchor="start", weight="bold")
text(tx + 60, ty, "Service", 11, anchor="start", weight="bold")
text(tx + 232, ty, "kg/h", 11, weight="bold")
text(tx + 285, ty, "°C", 11, weight="bold")
text(tx + 332, ty, "kPa", 11, weight="bold")
for i, (n, svc, flow, t, p) in enumerate(rows):
    y = ty + 20 + 24 * i
    text(tx, y, n, 11, anchor="start")
    text(tx + 60, y, svc, 11, anchor="start")
    text(tx + 232, y, flow, 11)
    text(tx + 285, y, t, 11)
    text(tx + 332, y, p, 11)

svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720" '
       'role="img" aria-label="Process flow diagram of a mechanical '
       'vapour recompression evaporator">\n' + "\n".join(E) + "\n</svg>\n")
(HERE / "sheet.svg").write_text(svg, encoding="utf-8")
(HERE / "sheet-v14.svg").write_text(svg, encoding="utf-8")
geom = {"streams": STREAMS, "junctions": JUNCTIONS,
        "viewBox": [0, 0, 1200, 720]}
(HERE / "sheet_geometry.json").write_text(
    json.dumps(geom, indent=1), encoding="utf-8")
print("sheet.svg written", len(svg))
