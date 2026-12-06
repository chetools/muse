#!/usr/bin/env python3
"""PFD-102: Linde nitrogen-oxygen air separation unit with crude argon
recovery. Layout per PFD-SPEC-001: traced symbol library
where a library glyph exists; multi-stream exchangers, condenser/
reboiler and air filter drawn per ISO 10628-2 under requirement S5.
Stream data are illustrative sample values on a 1000 kmol/h air basis;
every unit balance closes on displayed values within displayed
rounding (verified in check section). Units are stated in every table
heading, so no symbol is used before it is defined in words.
"""
import html, sys
sys.path.insert(0, "/home/hatch/workspace/custom-skills/local-process-flow-diagram-drawing/symbols")
import pfd_symbols as CS

W, H = 1680, 1190
INK = "#111111"
MAIN_W = 3.4
SUB_W = 1.3
EQ_W = 2.2
FONT = "Arial, Helvetica, sans-serif"
el = []
def add(s): el.append(s)
def line(x1, y1, x2, y2, w=MAIN_W):
    add(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{INK}" stroke-width="{w}"/>')
def path(pts, w=MAIN_W, dash=None):
    d = "M " + " L ".join(f"{x:.1f} {y:.1f}" for x, y in pts)
    da = f' stroke-dasharray="{dash}"' if dash else ""
    add(f'<path d="{d}" fill="none" stroke="{INK}" stroke-width="{w}"{da}/>')
def arrow(x, y, direction):
    s = 11
    if direction == "R": pts = f"{x},{y - s * 0.62} {x + s * 1.5},{y} {x},{y + s * 0.62}"
    elif direction == "L": pts = f"{x},{y - s * 0.62} {x - s * 1.5},{y} {x},{y + s * 0.62}"
    elif direction == "D": pts = f"{x - s * 0.62},{y} {x},{y + s * 1.5} {x + s * 0.62},{y}"
    else: pts = f"{x - s * 0.62},{y} {x},{y - s * 1.5} {x + s * 0.62},{y}"
    add(f'<polygon points="{pts}" fill="{INK}"/>')
def text(x, y, s, size=14, bold=False, anchor="middle"):
    b = ' font-weight="bold"' if bold else ""
    add(f'<text x="{x}" y="{y}" font-family="{FONT}" font-size="{size}"{b} text-anchor="{anchor}" fill="{INK}">{html.escape(s)}</text>')
def stream_no(x, y, n):
    add(f'<polygon points="{x - 19},{y} {x},{y - 14} {x + 19},{y} {x},{y + 14}" fill="white" stroke="{INK}" stroke-width="1.8"/>')
    text(x, y + 5, str(n), size=14, bold=True)
def stream_no_side(x, y, tx_, ty_, n):
    """Diamond beside a short segment, with a 0.25 mm leader (L4)."""
    line(x, y, tx_, ty_, w=1.0)
    stream_no(tx_, ty_, n)
def dot(x, y):
    add(f'<circle cx="{x}" cy="{y}" r="5" fill="{INK}"/>')

# ---------- library symbol placement (as sample PFD-101 rev.1) ----------
def inner_svg(key):
    s = CS.get_svg(key)
    return s[s.index(">") + 1: s.rindex("</svg>")].strip()
def place(key, tx, ty, s, flip=False):
    f = CS.get_frame(key)
    if flip:
        transform = f'translate({tx} {ty}) scale({-s} {s}) translate({-f[2]} {-f[1]})'
    else:
        transform = f'translate({tx} {ty}) scale({s} {s}) translate({-f[0]} {-f[1]})'
    add(f'<g transform="{transform}">{inner_svg(key)}</g>')
def place_valve_rot(cx, cy, s=1.0):
    """Valve_1 rotated 90 degrees clockwise; ports at (cx, cy-20s) and (cx, cy+20s)."""
    add(f'<g transform="translate({cx} {cy}) rotate(90) scale({s}) translate(-565 -565)">{inner_svg("valve_1")}</g>')
def port_sheet(key, tx, ty, s, flip=False):
    f = CS.get_frame(key)
    def m(px, py):
        if flip: return (tx + (f[2] - px) * s, ty + (py - f[1]) * s)
        return (tx + (px - f[0]) * s, ty + (py - f[1]) * s)
    return {name: m(px, py) for name, (px, py) in CS.get_ports(key).items()}

S_TERM = 0.65; S_COMP = 0.28; S_HX = 44 / 112; S_VES = 140 / 180
FEED = port_sheet("feed_1", 56, 337, S_TERM)
COMP = port_sheet("compressor_1", 275, 317.8, S_COMP)
E101 = port_sheet("heat_exchanger_1", 408.4, 326.4, S_HX)
VES = port_sheet("vessel_1", 500, 326.7, S_VES)
EXP = port_sheet("expander_1", 928, 317.8, S_COMP)
E104 = port_sheet("heat_exchanger_1", 1228, 126.4, S_HX)
E106 = port_sheet("heat_exchanger_1", 938.4, 726.4, S_HX)
E105 = port_sheet("heat_exchanger_1", 1358, 101.4, S_HX)
GAN_T = port_sheet("product_1", 30, 107, S_TERM, flip=True)
WAS_T = port_sheet("product_1", 30, 177, S_TERM, flip=True)
GOX_T = port_sheet("product_1", 30, 407, S_TERM, flip=True)
ARG_T = port_sheet("product_1", 1560, 187, S_TERM)
LIN_T = port_sheet("product_1", 1560, 557, S_TERM)
LOX_T = port_sheet("product_1", 1560, 627, S_TERM)
assert abs(FEED["outlet"][1] - 350) < 1 and abs(COMP["suction"][1] - 350) < 1
assert abs(E101["left"][1] - 350) < 1 and abs(VES["inlet"][1] - 350) < 1
assert abs(EXP["inlet"][1] - 350) < 1 and abs(E104["left"][1] - 150) < 1
assert abs(E106["left"][1] - 750) < 1 and abs(E105["bottom"][0] - 1380) < 1

# geometry constants
def col(tx, ty, s):
    """Column geometry from the scds_1 drawn outline (skill Section 9.10):
    top/bottom are the head apexes, chord_top/chord_bot bound the straight walls."""
    return dict(left=tx, right=tx + 60 * s, top=ty + 20 * s, bottom=ty + 305 * s,
                chord_top=ty + 35 * s, chord_bot=ty + 290 * s, cx=tx + 30 * s)
LP = col(1062.5, 145, 0.75)
HP = col(1062.5, 480, 0.75)
AR = col(1354.5, 205, 0.85)
MHE = dict(left=700, right=810, top=100, bottom=450)
E103B = dict(left=1040, right=1130, top=392, bottom=448)

# ---------- sheet frame and headings ----------
add(f'<rect x="0" y="0" width="{W}" height="{H}" fill="white"/>')
add(f'<rect x="18" y="18" width="{W - 36}" height="{H - 36}" fill="none" stroke="{INK}" stroke-width="2.4"/>')
text(60, 78, "PROCESS FLOW DIAGRAM", size=27, bold=True, anchor="start")
text(60, 108, "Linde nitrogen–oxygen air separation unit with crude argon recovery  |  Sample values", size=14, anchor="start")

# cold box boundary (dashed, auxiliary weight)
add(f'<rect x="690" y="85" width="955" height="705" fill="none" stroke="{INK}" stroke-width="1.3" stroke-dasharray="10 7"/>')
text(1632, 108, "Cold box", size=13, bold=True, anchor="end")

# ---------- streams ----------
STREAMS = {}
ALL_SEG_LISTS = []
def stream(n, pts):
    STREAMS.setdefault(n, []).append(pts)
    ALL_SEG_LISTS.append((n, pts))
    path(pts)

stream(1, [FEED["outlet"], (150, 350)])
stream(2, [(215, 350), COMP["suction"]])
stream(3, [COMP["discharge"], E101["left"]])
stream(4, [E101["right"], VES["inlet"]])
stream(5, [VES["outlet"], (MHE["left"], 350)])
stream(6, [(MHE["right"], 350), (895, 350)])
stream(7, [(895, 350), (895, 640), (HP["left"], 640)])
stream(8, [(895, 350), EXP["inlet"]])
stream(9, [EXP["outlet"], (LP["left"], 350)])
stream(10, [(HP["cx"], HP["top"]), (HP["cx"], E103B["bottom"])])
stream(32, [(E103B["right"], 420), (1185, 420), (1185, 310)])
stream(11, [(1185, 310), (1185, 150), E104["left"]])
S12_TOP = HP["chord_top"] - 15 * 0.75 * (1 - ((1100 - HP["cx"]) / (30 * 0.75)) ** 2) ** 0.5  # head ellipse at x = 1100
stream(12, [(1100, E103B["bottom"]), (1100, S12_TOP)])
stream(13, [E104["right"], (1320, 150), (1320, 195)])
stream(14, [(1320, 235), (LP["right"], 235)])
stream(15, [(HP["cx"], HP["bottom"]), (HP["cx"], 750), E106["right"]])
stream(16, [E106["left"], (845, 750), (845, 505)])
stream(17, [(845, 465), (845, 300), (955, 300)])
stream(17, [(975, 300), (LP["left"], 300)])
stream(18, [(E103B["left"], 420), (MHE["right"], 420)])
stream(19, [(LP["left"], 190), (990, 190)])
stream(19, [(880, 190), (MHE["right"], 190)])
stream(20, [(LP["cx"], LP["top"]), (LP["cx"], 120), (MHE["right"], 120)])
stream(21, [(MHE["left"], 420), GOX_T["inlet_edge"]])
stream(22, [(MHE["left"], 190), WAS_T["inlet_edge"]])
stream(23, [(MHE["left"], 120), GAN_T["inlet_edge"]])
stream(24, [(AR["cx"], AR["top"]), E105["bottom"]])
stream(25, [E105["right"], (1560, 125), (1560, 200)])
stream(26, [(1560, 200), (1430, 200), (1430, 250), (AR["right"], 250)])
stream(27, [(1560, 200), ARG_T["inlet_edge"]])
stream(28, [(LP["right"], 285), (1300, 285), (1300, 300), (AR["left"], 300)])
stream(29, [(AR["left"], 440), (1210, 440), (1210, 340), (LP["right"], 340)])
stream(30, [(1085, 383), (1240, 383), (1240, 640), LOX_T["inlet_edge"]])
stream(31, [(1185, 310), (1285, 310), (1285, 570), LIN_T["inlet_edge"]])
dot(895, 350); dot(1560, 200); dot(1085, 383); dot(1185, 310)
line(1085, LP["bottom"], 1085, 392)  # nozzle stub: T-102 bottoms into E-103 top (assembly bridge)

# utility stubs and continuation terminals (subsidiary weight, not numbered
# streams). Continuation terminals come in named pairs (skill Section 9.11):
# each label names the counterpart end, which is drawn on the sheet.
# E-101 cooling water: external utility, in at the bottom, out at the top.
line(430.4, 372, 430.4, 408, w=SUB_W); arrow(430.4, 394, "U")
text(442, 404, "Cooling water in", size=11.5, anchor="start")
line(430.4, 327.6, 430.4, 302, w=SUB_W); arrow(430.4, 316, "U")
text(418, 322, "Cooling water out", size=11.5, anchor="end")
# Waste nitrogen detour: stream 20 tees south to E-106, E-106 to E-104,
# E-104 back to stream 20 (pairs WN1, WN2, WN3).
line(990, 190, 990, 224, w=SUB_W); arrow(990, 208, "D")
text(992, 208, "19 to E-104", size=11.5, anchor="start")
line(880, 190, 880, 162, w=SUB_W); arrow(880, 180, "D")
text(895, 182, "Stream 19 from E-106", size=11.5, anchor="start")
line(960.4, 772, 960.4, 792, w=SUB_W); arrow(960.4, 790, "U")
text(972, 784, "Stream 19 from E-104", size=11.5, anchor="start")
line(960.4, 727.6, 960.4, 703, w=SUB_W); arrow(960.4, 716, "U")
text(972, 712, "19 return", size=11.5, anchor="start")
line(1250, 172, 1250, 196, w=SUB_W); arrow(1250, 190, "U")
text(1262, 190, "From stream 19", size=11.5, anchor="start")
line(1250, 127.6, 1250, 102, w=SUB_W); arrow(1250, 112, "U")
text(1262, 108, "Stream 19 to E-106", size=11.5, anchor="start")
# Rich liquid detour: stream 18 tees north to E-105 and returns to
# stream 18 (pairs RL1, RL2).
line(955, 300, 955, 222, w=SUB_W); arrow(955, 238, "U")
text(938, 240, "Stream 17 to E-105", size=11.5, anchor="end")
line(975, 300, 975, 222, w=SUB_W); arrow(975, 240, "D")
text(968, 215, "Stream 17 from E-105", size=11.5, anchor="end")
line(1330, 125, E105["left"][0], 125, w=SUB_W); arrow(1344, 125, "R")
text(1350, 140, "From stream 17", size=11.5, anchor="end")
line(1380, 101.4, 1380, 90, w=SUB_W)
text(1395, 98, "Stream 17 return", size=11.5, anchor="start")


# flow arrows at inlets and on long runs
for x, y, d in [(125, 350, "R"), (245, 350, "R"), (368, 350, "R"), (476, 350, "R"),
                (670, 350, "R"), (852, 350, "R"), (1022, 350, "R"),
                (980, 640, "R"), (1085, 462, "U"), (1100, 466, "D"),
                (1185, 300, "U"), 
                (1290, 235, "L"), (1033, 750, "L"), (891, 750, "L"),
                (845, 620, "U"), (880, 300, "R"), (925, 420, "L"),
                (1048, 190, "L"), (947, 120, "L"), (400, 420, "L"),
                (400, 190, "L"), (400, 120, "L"),
                (1425, 125, "R"), (1460, 200, "L"), (1140, 285, "R"), (1330, 570, "R"), (1300, 640, "R"),
                (1325, 300, "R"), (1560, 168, "D"), (1330, 440, "L"), (1210, 360, "U"), (1185, 360, "U"), (1150, 383, "R"), (895, 450, "D")]:
    arrow(x, y, d)

# ---------- custom symbols (ISO 10628-2 forms, requirement S5) ----------
# F-101 air filter: rectangle with internal mesh lines
add(f'<rect x="150" y="323" width="65" height="54" fill="white" stroke="{INK}" stroke-width="{EQ_W}"/>')
for gx in (163, 176, 189, 202):
    line(gx, 323, gx, 377, w=1.0)
# E-102 main heat exchanger: multi-stream plate-fin box
add(f'<rect x="{MHE["left"]}" y="{MHE["top"]}" width="110" height="350" fill="white" stroke="{INK}" stroke-width="{EQ_W}"/>')
path([(716, 425), (736, 125), (756, 425), (776, 125), (794, 425)], w=1.0)
# E-103 main condenser/reboiler: integrated box between the columns
add(f'<rect x="{E103B["left"]}" y="{E103B["top"]}" width="90" height="56" fill="white" stroke="{INK}" stroke-width="{EQ_W}"/>')
line(1052, 436, 1118, 404, w=1.0); line(1052, 404, 1118, 436, w=1.0)

# ---------- library symbols ----------
place("feed_1", 56, 337, S_TERM)
place("compressor_1", 275, 317.8, S_COMP)
place("heat_exchanger_1", 408.4, 326.4, S_HX)
place("vessel_1", 500, 326.7, S_VES)
place("expander_1", 928, 317.8, S_COMP)
place("scds_1", 1062.5, 145, 0.75)
place("scds_1", 1062.5, 480, 0.75)
place("scds_1", 1354.5, 205, 0.85)
place("heat_exchanger_1", 1228, 126.4, S_HX)
place("heat_exchanger_1", 938.4, 726.4, S_HX)
place("heat_exchanger_1", 1358, 101.4, S_HX)
place_valve_rot(845, 485)
place_valve_rot(1320, 215)
place("product_1", 30, 107, S_TERM, flip=True)
place("product_1", 30, 177, S_TERM, flip=True)
place("product_1", 30, 407, S_TERM, flip=True)
place("product_1", 1560, 187, S_TERM)
place("product_1", 1560, 557, S_TERM)
place("product_1", 1560, 627, S_TERM)

# stream number diamonds (L4: on a horizontal segment; side placement for short segments)
for x, y, n in [(125, 350, 1), (245, 350, 2), (368, 350, 3), (476, 350, 4),
                (670, 350, 5), (852, 350, 6), (980, 640, 7), (1022, 350, 9),
                (1296, 150, 13), (1136, 235, 14),
                (1380, 194, 24), (1157, 420, 32),
                (1033, 750, 15), (891, 750, 16), (1206, 150, 11), (1028, 300, 17),
                (925, 420, 18), (1020, 190, 19), (947, 120, 20),
                (400, 420, 21), (400, 190, 22), (400, 120, 23),
                (1480, 125, 25), (1495, 200, 26), (1589, 200, 27),
                (1250, 285, 28), (1280, 440, 29), (1450, 640, 30), (1450, 570, 31)]:
    stream_no(x, y, n)
stream_no_side(912, 350, 900, 325, 8)
stream_no_side(1085, 464, 1030, 470, 10)
stream_no_side(1100, 464, 1155, 464, 12)


# ---------- equipment tags and product names ----------
text(60, 330, "Fresh air", size=13.5, bold=True, anchor="start")
text(182, 300, "F-101", size=16, bold=True); text(182, 318, "Air filter", size=12.5)
text(302, 282, "C-101", size=16, bold=True); text(302, 300, "Main air compressor", size=12.5)
text(430, 285, "E-101", size=16, bold=True); text(430, 303, "Aftercooler", size=12.5)
text(500, 285, "V-101", size=16, bold=True, anchor="start"); text(500, 303, "Molecular sieve adsorber (twin)", size=12.5, anchor="start")
text(822, 140, "E-102", size=16, bold=True, anchor="start"); text(822, 158, "Main heat exchanger", size=12.5, anchor="start")
text(955, 402, "X-101", size=16, bold=True)
text(940, 260, "T-102", size=16, bold=True, anchor="end"); text(940, 278, "Low-pressure column", size=12.5, anchor="end")
text(1050, 600, "T-101", size=16, bold=True, anchor="end"); text(1050, 618, "Pressure column", size=12.5, anchor="end")
text(1030, 435, "E-103", size=16, bold=True, anchor="end"); text(1030, 453, "Condenser / reboiler", size=12.5, anchor="end")
text(1220, 130, "E-104", size=15, bold=True, anchor="end")
text(1412, 178, "E-105", size=16, bold=True, anchor="start")
text(1445, 300, "T-103", size=16, bold=True, anchor="start"); text(1445, 318, "Crude argon column", size=12.5, anchor="start")
text(940, 697, "E-106", size=16, bold=True, anchor="end"); text(940, 715, "Rich liquid subcooler", size=12.5, anchor="end")
text(838, 492, "VLV-101", size=13, bold=True, anchor="end")
text(1300, 225, "VLV-102", size=13, bold=True, anchor="end")
text(180, 144, "Gaseous nitrogen", size=13.5, bold=True, anchor="start")
text(180, 214, "Waste nitrogen", size=13.5, bold=True, anchor="start")
text(180, 444, "Gaseous oxygen", size=13.5, bold=True, anchor="start")
text(1545, 160, "Crude argon", size=13.5, bold=True, anchor="end")
text(1545, 545, "Liquid nitrogen", size=13.5, bold=True, anchor="end")
text(1545, 615, "Liquid oxygen", size=13.5, bold=True, anchor="end")

# ---------- equipment summary (empty south-west area) ----------
text(60, 478, "Equipment summary", size=14.5, bold=True, anchor="start")
equip_l = [("F-101", "Air filter"), ("C-101", "Main air compressor"), ("E-101", "Aftercooler"),
           ("V-101", "Molecular sieve adsorber (twin)"), ("E-102", "Main heat exchanger (multi-stream)"),
           ("X-101", "Expansion turbine"), ("E-103", "Main condenser / reboiler"), ("E-104", "Nitrogen subcooler")]
equip_r = [("E-105", "Crude argon condenser"), ("E-106", "Rich liquid subcooler"),
           ("T-101", "Pressure column"), ("T-102", "Low-pressure column"),
           ("T-103", "Crude argon column"), ("VLV-101", "Rich liquid throttle valve"),
           ("VLV-102", "Nitrogen throttle valve")]
for r, (tag, name) in enumerate(equip_l):
    yy = 502 + r * 24
    text(60, yy, tag, size=12, bold=True, anchor="start"); text(140, yy, name, size=12, anchor="start")
for r, (tag, name) in enumerate(equip_r):
    yy = 502 + r * 24
    text(380, yy, tag, size=12, bold=True, anchor="start"); text(472, yy, name, size=12, anchor="start")

text(60, 706, "Notes: E-105 is cooled by rich liquid (stream 17). Waste nitrogen (stream 19) cools E-104, then E-106.", size=11.5, anchor="start")
text(60, 734, "Stream phases:", size=12, bold=True, anchor="start")
text(60, 758, "All vapour: streams 1 to 10, 18 to 24 and 28.  All liquid: streams 11, 12, 13, 15, 16, 25, 26, 27, 29, 30, 31 and 32.", size=12, anchor="start")
text(60, 782, "Vapour and liquid together (two-phase): stream 14, the outlet of throttling valve VLV-102, and stream 17, the outlet of throttling valve VLV-101.", size=12, anchor="start")

# ---------- stream table (two blocks of 16) ----------
# (n, flow kmol/h, temp degC, pressure kPa, N2 mol%, O2 mol%, Ar mol%, phase)
streams = [
    (1, "1000", "20", "101", "78.0", "21.0", "1.0", "Vapour"),
    (2, "1000", "20", "100", "78.0", "21.0", "1.0", "Vapour"),
    (3, "1000", "175", "625", "78.0", "21.0", "1.0", "Vapour"),
    (4, "1000", "22", "600", "78.0", "21.0", "1.0", "Vapour"),
    (5, "1000", "20", "590", "78.0", "21.0", "1.0", "Vapour"),
    (6, "1000", "−171", "568", "78.0", "21.0", "1.0", "Vapour"),
    (7, "800", "−171", "568", "78.0", "21.0", "1.0", "Vapour"),
    (8, "200", "−171", "568", "78.0", "21.0", "1.0", "Vapour"),
    (9, "200", "−182", "138", "78.0", "21.0", "1.0", "Vapour"),
    (10, "600", "−177", "555", "97.0", "2.0", "1.0", "Vapour"),
    (11, "350", "−178", "555", "97.0", "2.0", "1.0", "Liquid"),
    (12, "200", "−178", "555", "97.0", "2.0", "1.0", "Liquid"),
    (13, "350", "−181", "545", "97.0", "2.0", "1.0", "Liquid"),
    (14, "350", "−193", "130", "97.0", "2.0", "1.0", "Two-phase"),
    (15, "400", "−173", "558", "59.0", "40.0", "1.0", "Liquid"),
    (16, "400", "−176", "552", "59.0", "40.0", "1.0", "Liquid"),
    (17, "400", "−189", "138", "59.0", "40.0", "1.0", "Two-phase"),
    (18, "150", "−179", "130", "1.0", "99.0", "0.0", "Vapour"),
    (19, "290", "−191", "125", "97.0", "2.8", "0.2", "Vapour"),
    (20, "450", "−192", "120", "99.5", "0.5", "0.0", "Vapour"),
    (21, "150", "15", "115", "1.0", "99.0", "0.0", "Vapour"),
    (22, "290", "15", "105", "97.0", "2.8", "0.2", "Vapour"),
    (23, "450", "15", "110", "99.5", "0.5", "0.0", "Vapour"),
    (24, "30", "−184", "120", "5.0", "5.0", "90.0", "Vapour"),
    (25, "30", "−185", "120", "5.0", "5.0", "90.0", "Liquid"),
    (26, "20", "−185", "120", "5.0", "5.0", "90.0", "Liquid"),
    (27, "10", "−185", "120", "5.0", "5.0", "90.0", "Liquid"),
    (28, "100", "−181", "130", "1.0", "90.0", "9.0", "Vapour"),
    (29, "90", "−181", "128", "0.6", "99.4", "0.0", "Liquid"),
    (30, "50", "−181", "130", "1.0", "99.0", "0.0", "Liquid"),
    (31, "50", "−178", "555", "97.0", "2.0", "1.0", "Liquid"),
    (32, "400", "−178", "555", "97.0", "2.0", "1.0", "Liquid"),
]
heads = ["Stream", "Flow rate (kmol/h)", "Temperature (°C)", "Pressure (kPa)",
         "Nitrogen (mol %)", "Oxygen (mol %)", "Argon (mol %)", "Phase"]
colw = [46, 104, 104, 92, 92, 92, 84, 86]
rowh = 17
text(60, 824, "Stream table — flow rates, temperatures, pressures and compositions are sample values", size=14.5, bold=True, anchor="start")
for blk, x0 in enumerate((60, 860)):
    ty = 838
    nrows = len((streams[:16] if blk == 0 else streams[16:])) + 1
    add(f'<rect x="{x0}" y="{ty}" width="{sum(colw)}" height="{rowh * nrows}" fill="none" stroke="{INK}" stroke-width="1.4"/>')
    cx = x0
    for wdt, htxt in zip(colw, heads):
        text(cx + wdt / 2, ty + 13, htxt, size=10, bold=True); cx += wdt
    for i in range(1, nrows):
        add(f'<line x1="{x0}" y1="{ty + rowh * i}" x2="{x0 + sum(colw)}" y2="{ty + rowh * i}" stroke="{INK}" stroke-width="0.6"/>')
    cx = x0
    for wdt in colw[:-1]:
        cx += wdt
        add(f'<line x1="{cx}" y1="{ty}" x2="{cx}" y2="{ty + rowh * nrows}" stroke="{INK}" stroke-width="0.6"/>')
    for r, row in enumerate((streams[:16] if blk == 0 else streams[16:])):
        cx = x0
        for c, val in enumerate(row):
            text(cx + colw[c] / 2, ty + rowh * (r + 1) + 13, str(val), size=10.5, bold=(c == 0 or c == 7)); cx += colw[c]

# ---------- title strip ----------
add(f'<rect x="60" y="1132" width="1560" height="34" fill="none" stroke="{INK}" stroke-width="1.6"/>')
text(74, 1155, "Linde air separation unit — PFD-102", size=13.5, bold=True, anchor="start")
text(840, 1155, "Sample process flow diagram  |  Stream values are sample values, not a converged simulation", size=12)
text(1606, 1155, "Drawn: Muse  |  2026-11-22  |  Revision 11  |  Sheet 1 of 1", size=12, anchor="end")

svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">\n'
       + "\n".join(el) + "\n</svg>\n")
with open("/home/hatch/workspace/muse-repo-main/linde-asu/pfd/linde-asu-pfd-v11.svg", "w") as f:
    f.write(svg)
print("SVG written:", len(svg), "bytes")

# ---------- verification ----------
COMP = {}  # stream -> (total, N2, O2, Ar) kmol/h from displayed values
for row in streams:
    n, fl, nn, oo, aa = row[0], float(row[1]), float(row[4]), float(row[5]), float(row[6])
    COMP[n] = (fl, fl * nn / 100, fl * oo / 100, fl * aa / 100)
def bal(name, ins, outs, tol=0.25):
    for i in range(4):
        d = abs(sum(COMP[s][i] for s in ins) - sum(COMP[s][i] for s in outs))
        assert d <= tol, f"{name} component {i} off by {d}"
    print("balance OK:", name)
bal("front end + MHE air pass", [1], [6])
bal("cold air split", [6], [7, 8]); bal("expander", [8], [9])
bal("pressure column", [7, 12], [10, 15]); bal("condenser/reboiler", [10], [32, 12]); bal("E-103 condensate split", [32], [11, 31])
bal("nitrogen subcooler", [11], [13]); bal("nitrogen valve", [13], [14])
bal("rich subcooler", [15], [16]); bal("rich valve", [16], [17])
bal("low-pressure column", [9, 14, 17, 29], [18, 19, 20, 28, 30])
bal("argon column", [28, 26], [24, 29]); bal("argon condenser", [24], [25])
bal("argon split", [25], [26, 27])
bal("MHE product passes", [18, 19, 20], [21, 22, 23])
bal("overall", [1], [21, 22, 23, 27, 30, 31])
# identity cross-count (A4)
assert sorted(STREAMS) == list(range(1, 33)), sorted(STREAMS)
assert sorted(r[0] for r in streams) == list(range(1, 33))
print("identity cross-count OK: 32 streams")
# bends
per_stream = {}
for n, pts in ALL_SEG_LISTS: per_stream[n] = per_stream.get(n, 0) + (len(pts) - 2)
print("bends:", per_stream, "total:", sum(per_stream.values()), "max:", max(per_stream.values()))
assert max(per_stream.values()) <= 2
# crossings
def inter(a, b, c, d):
    def o(p, q, r): return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return (o(a, b, c) * o(a, b, d) < 0) and (o(c, d, a) * o(c, d, b) < 0)
allsegs = []
for n, pts in ALL_SEG_LISTS:
    for i in range(len(pts) - 1): allsegs.append((n, (pts[i], pts[i + 1])))
cross = []
for i in range(len(allsegs)):
    for j in range(i + 1, len(allsegs)):
        (n1, s1), (n2, s2) = allsegs[i], allsegs[j]
        if n1 != n2 and inter(s1[0], s1[1], s2[0], s2[1]): cross.append((n1, n2))
print("crossings:", len(cross), cross)
Lt = sum(abs(s[1][0] - s[0][0]) + abs(s[1][1] - s[0][1]) for _, s in allsegs)
print("total routed length (drawing units):", round(Lt, 1), "= mm at final scale:", round(Lt / 4, 1))
# minimum parallel spacing (overlapping projections only)
smin = 1e9
for i in range(len(allsegs)):
    for j in range(i + 1, len(allsegs)):
        (n1, s1), (n2, s2) = allsegs[i], allsegs[j]
        if n1 == n2: continue
        (a, b), (c, d) = s1, s2
        if a[1] == b[1] and c[1] == d[1]:  # both horizontal
            if min(b[0], d[0]) - max(a[0], c[0]) > 0: smin = min(smin, abs(a[1] - c[1]))
        if a[0] == b[0] and c[0] == d[0]:  # both vertical
            if min(b[1], d[1]) - max(a[1], c[1]) > 0: smin = min(smin, abs(a[0] - c[0]))
print("s_min (drawing units):", smin, "= mm:", smin / 4)


# ---------- connectivity audit (PFD skill Section 9.9): build fails on any defect ----------
sys.path.insert(0, "/home/hatch/workspace/custom-skills/local-process-flow-diagram-drawing/checks")
from connectivity_check import run_audit

AUD_SEGMENTS = [{"pts": pts, "kind": "process", "stream": n} for n, pts in ALL_SEG_LISTS]
AUD_SEGMENTS += [
    {"pts": [(1085, LP["bottom"]), (1085, 392)], "kind": "nozzle", "stream": None},
    {"pts": [(430.4, 372), (430.4, 408)], "kind": "stub", "stream": None, "utility": "cooling water"},
    {"pts": [(430.4, 327.6), (430.4, 302)], "kind": "stub", "stream": None, "utility": "cooling water"},
    {"pts": [(990, 190), (990, 224)], "kind": "stub", "stream": None, "pair": "WN1", "cid": "S19-out", "names": "E104-bottom"},
    {"pts": [(960.4, 772), (960.4, 792)], "kind": "stub", "stream": None, "pair": "WN2", "cid": "E106-bottom", "names": "E104-top"},
    {"pts": [(960.4, 727.6), (960.4, 703)], "kind": "stub", "stream": None, "pair": "WN3", "cid": "E106-top", "names": "S19-return"},
    {"pts": [(1250, 172), (1250, 196)], "kind": "stub", "stream": None, "pair": "WN1", "cid": "E104-bottom", "names": "S19-out"},
    {"pts": [(1250, 127.6), (1250, 102)], "kind": "stub", "stream": None, "pair": "WN2", "cid": "E104-top", "names": "E106-bottom"},
    {"pts": [(880, 190), (880, 162)], "kind": "stub", "stream": None, "pair": "WN3", "cid": "S19-return", "names": "E106-top"},
    {"pts": [(955, 300), (955, 222)], "kind": "stub", "stream": None, "pair": "RL1", "cid": "S17-out", "names": "E105-west"},
    {"pts": [(1330, 125), E105["left"]], "kind": "stub", "stream": None, "pair": "RL1", "cid": "E105-west", "names": "S17-out"},
    {"pts": [(1380, 101.4), (1380, 90)], "kind": "stub", "stream": None, "pair": "RL2", "cid": "E105-top", "names": "S17-return"},
    {"pts": [(975, 300), (975, 222)], "kind": "stub", "stream": None, "pair": "RL2", "cid": "S17-return", "names": "E105-top"},
    {"pts": [(912, 350), (900, 325)], "kind": "leader", "stream": 8},
    {"pts": [(1085, 464), (1030, 470)], "kind": "leader", "stream": 10},
    {"pts": [(1100, 464), (1155, 464)], "kind": "leader", "stream": 12},
]
AUD_PORTS = {
    "F-101": {"left": (150, 350), "right": (215, 350)},
    "FEED": dict(FEED), "C-101": port_sheet("compressor_1", 275, 317.8, S_COMP), "E-101": dict(E101), "V-101": dict(VES),
    "X-101": dict(EXP), "E-104": dict(E104), "E-105": dict(E105), "E-106": dict(E106),
    "E-102": {f"L{y}": (700, y) for y in (120, 190, 350, 420)} | {f"R{y}": (810, y) for y in (120, 190, 350, 420)},
    "E-103": {"left": (1040, 420), "right": (1130, 420), "bottom_c": (1085, 448), "bottom_r": (1100, 448), "top_c": (1085, 392)},
    "T-102": {"overhead": (LP["cx"], LP["top"]), "bottoms": (LP["cx"], LP["bottom"]), "L190": (LP["left"], 190), "L300": (LP["left"], 300), "L350": (LP["left"], 350), "R235": (LP["right"], 235), "R285": (LP["right"], 285), "R340": (LP["right"], 340)},
    "T-101": {"overhead": (HP["cx"], HP["top"]), "overhead_r": (1100, S12_TOP), "bottoms": (HP["cx"], HP["bottom"]), "L640": (HP["left"], 640)},
    "T-103": {"overhead": (AR["cx"], AR["top"]), "bottoms": (AR["cx"], AR["bottom"]), "L300": (AR["left"], 300), "L440": (AR["left"], 440), "R250": (AR["right"], 250)},
    "VLV-101": {"top": (845, 465), "bottom": (845, 505)},
    "VLV-102": {"top": (1320, 195), "bottom": (1320, 235)},
}
AUD_USE = {}
for tag, pd in AUD_PORTS.items():
    for name in pd: AUD_USE[(tag, name)] = "stream"
AUD_USE[("E-103", "top_c")] = "nozzle"
AUD_USE[("FEED", "inlet_edge")] = ("blanked", "sheet-edge side of the feed terminal glyph")
AUD_USE[("T-102", "bottoms")] = "nozzle"

AUD_USE[("V-101", "bottom")] = ("blanked", "adsorber drain not shown at PFD level")

AUD_USE[("T-103", "bottoms")] = ("blanked", "argon column bottoms return is drawn as side entry stream 30 at the column base")
AUD_BOXES = {
    "T-102": (1062.5, 145, 1107.5, 385), "T-101": (1062.5, 480, 1107.5, 720),
    "T-103": (1354.5, 205, 1405.5, 477), "E-103": (1040, 392, 1130, 448),
    "E-102": (700, 100, 810, 450), "F-101": (150, 323, 215, 377),
    "VLV-101": (835, 465, 855, 505), "VLV-102": (1310, 195, 1330, 235),
}
AUD_LABELS = [((442, 404), "Cooling water in"), ((418, 322), "Cooling water out"),
              ((992, 208), "19 to E-104"), ((895, 182), "Stream 19 from E-106"),
              ((972, 784), "Stream 19 from E-104"), ((972, 712), "19 return"),
              ((1262, 190), "From stream 19"), ((1262, 108), "Stream 19 to E-106"),
              ((938, 240), "Stream 17 to E-105"), ((968, 215), "Stream 17 from E-105"),
              ((1350, 140), "From stream 17"), ((1395, 98), "Stream 17 return")]
AUD_DIAMONDS = [{"centre": c, "stream": n, "on_segment": True} for c, n in
    [((125,350),1),((245,350),2),((368,350),3),((476,350),4),((670,350),5),((852,350),6),
     ((980,640),7),((1022,350),9),((1196,150),11),((1296,150),13),((1136,235),14),
     ((1380,194),24),
     ((1033,750),15),((891,750),16),((1206,150),11),((1028,300),17),((925,420),18),((1020,190),19),
     ((947,120),20),((400,420),21),((400,190),22),((400,120),23),((1425,125),25),
     ((1495,200),26),((1250,285),28),((1280,440),29),((1450,640),30),((1450,570),31)]]
AUD_DIAMONDS += [{"centre": c, "stream": n, "on_segment": False} for c, n in
    [((900,325),8),((1030,470),10),((1155,464),12),((1589,200),27)]]
AUD_TERMINALS = [GAN_T["inlet_edge"], WAS_T["inlet_edge"], GOX_T["inlet_edge"], ARG_T["inlet_edge"], LOX_T["inlet_edge"], LIN_T["inlet_edge"]]
AUD_ARROWS = [(125, 350, 1), (245, 350, 2), (368, 350, 3), (476, 350, 4),
              (670, 350, 5), (852, 350, 6), (1022, 350, 9), (980, 640, 7),
              (1085, 462, 10), (1100, 466, 12), (1185, 300, 11), 
              (1290, 235, 14), (1033, 750, 15), (891, 750, 16), (845, 620, 16),
              (880, 300, 17), (925, 420, 18), (1048, 190, 19), (947, 120, 20),
              (400, 420, 21), (400, 190, 22), (400, 120, 23),
              (1425, 125, 25), (1460, 200, 26), (1140, 285, 28), (1325, 300, 28), (1560, 168, 25), (1185, 360, 32), (1150, 383, 30), (895, 450, 7),
              (1330, 440, 29), (1210, 360, 29), (1300, 640, 30), (1330, 570, 31),
              (430.4, 394, None), (430.4, 316, None), (990, 208, None),
              (880, 180, None), (960.4, 790, None), (960.4, 716, None),
              (1250, 190, None), (1250, 112, None), (955, 238, None),
              (975, 240, None), (1344, 125, None)]
AUD_ASSEMBLY = [("T-102", "E-103", 392 - LP["bottom"], True), ("T-101", "E-103", HP["top"] - 448, True)]
def col_outline(c):
    rx = (c["right"] - c["left"]) / 2; ry = c["chord_top"] - c["top"]
    return [("point", (c["cx"], c["top"])), ("point", (c["cx"], c["bottom"])),
            ("ellipse", (c["cx"], c["chord_top"]), (rx, ry)),
            ("ellipse", (c["cx"], c["chord_bot"]), (rx, ry)),
            ("seg", (c["left"], c["chord_top"]), (c["left"], c["chord_bot"])),
            ("seg", (c["right"], c["chord_top"]), (c["right"], c["chord_bot"]))]
def hx_outline(ports, s):
    cx = (ports["left"][0] + ports["right"][0]) / 2; cy = ports["left"][1]
    return [("circle", (cx, cy), 56 * s)]
AUD_OUTLINES = {
    "T-102": col_outline(LP), "T-101": col_outline(HP), "T-103": col_outline(AR),
    "E-103": [("seg", (1040, 392), (1130, 392)), ("seg", (1040, 448), (1130, 448)),
              ("seg", (1040, 392), (1040, 448)), ("seg", (1130, 392), (1130, 448))],
    "E-104": hx_outline(E104, S_HX), "E-105": hx_outline(E105, S_HX), "E-106": hx_outline(E106, S_HX),
    "E-102": [("seg", (700, 100), (810, 100)), ("seg", (700, 450), (810, 450)),
              ("seg", (700, 100), (700, 450)), ("seg", (810, 100), (810, 450))],
}
defects = run_audit(AUD_SEGMENTS, AUD_PORTS, AUD_USE, AUD_BOXES,
                    [(895, 350), (1560, 200), (1085, 383), (1185, 310)],
                    AUD_TERMINALS, AUD_LABELS,
                    AUD_DIAMONDS, AUD_ASSEMBLY, outlines=AUD_OUTLINES, check_passes=True,
                    detours=[((990, 190), (880, 190)), ((955, 300), (975, 300))],
                    arrows=AUD_ARROWS)
for code, msg in defects:
    print("CONNECTIVITY DEFECT", code, msg)
assert not defects, f"connectivity audit: {len(defects)} defect(s) - build fails (skill Section 9.9)"
print("connectivity audit OK: 0 defects (skill Sections 9.9, 9.10 and 9.11)")

# ---------- page hover data export (does not alter the sheet) ----------
# Geometry (STREAMS polylines) and stream-table values for the page's
# hover/tap stream tooltips. Extra hit segments: the drawn detour stubs
# of streams 17 and 19, which the stream() calls above do not carry.
import json as _json
_hit_extra = {
    17: [[(955, 300), (955, 222)], [(975, 300), (975, 222)]],
    19: [[(990, 190), (990, 224)], [(880, 190), (880, 162)]],
}
_export = {}
for _row in streams:
    _n = _row[0]
    _segs = [[[float(x), float(y)] for x, y in pts] for pts in STREAMS[_n]]
    _segs += [[[float(x), float(y)] for x, y in pts] for pts in _hit_extra.get(_n, [])]
    _export[_n] = dict(segments=_segs, flow=_row[1], temp=_row[2], pressure=_row[3],
                       n2=_row[4], o2=_row[5], ar=_row[6], phase=_row[7])
with open("/home/hatch/workspace/muse-repo-main/linde-asu/pfd/streams_hover-v11.json", "w") as _f:
    _json.dump(_export, _f)
print("hover data written:", len(_export), "streams")
