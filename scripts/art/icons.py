"""Draws the menu icons (Lucide outlines, ISC licence) as solid objects on one sheet, 7 x 4 cells.

Needs the Blender Python module and svgelements: python icons.py icons.json sheet.png
"""
import json, math, sys
import bpy
from mathutils import Vector
from svgelements import Path, Circle, Ellipse, Rect, SimpleLine, Polyline, Polygon, Close, Line, Move
icons = json.load(open(sys.argv[1])); COLS, ROWS = 7, 4
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene

def mat(name, color, rough, metal, coat=.6):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    for k, v in {'Base Color': color + (1,), 'Roughness': rough, 'Metallic': metal, 'Coat Weight': coat, 'Coat Roughness': .12}.items(): b.inputs[k].default_value = v
    return m
body, line, front = mat('body', (.52, .66, .76), .3, .25), mat('line', (.62, .75, .84), .25, .35), mat('front', (.045, .15, .21), .35, .2)

def points(kind, a):
    f = lambda k, d=0: float(a.get(k, d))
    s = {'path': lambda: Path(a['d']), 'circle': lambda: Path(Circle(f('cx'), f('cy'), f('r'))), 'ellipse': lambda: Path(Ellipse(f('cx'), f('cy'), f('rx'), f('ry'))),
         'rect': lambda: Path(Rect(f('x'), f('y'), f('width'), f('height'), f('rx'), f('ry', a.get('rx', 0)))), 'line': lambda: Path(SimpleLine(f('x1'), f('y1'), f('x2'), f('y2'))),
         'polyline': lambda: Path(Polyline(a['points'])), 'polygon': lambda: Path(Polygon(a['points']))}[kind]()
    for sub in s.as_subpaths():
        p = Path(sub); pts = []
        for seg in p:
            if isinstance(seg, Move): continue
            n = 1 if isinstance(seg, (Line, Close)) else 14
            if seg.start is None or seg.end is None: continue
            for i in range(n + 1):
                q = seg.point(i / n)
                if not pts or math.dist(pts[-1], (q.x, q.y)) > .02: pts.append((q.x, q.y))
        if len(pts) < 2: 
            q = p.first_point; pts = [(q.x, q.y), (q.x + .02, q.y)]
        closed = math.dist(pts[0], pts[-1]) < .05
        yield pts[:-1] if closed and len(pts) > 3 else pts, closed and len(pts) > 3

def curve(rings, closed, origin, z, m, solid):
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '2D' if solid else '3D'; c.bevel_resolution = 6
    if solid: c.fill_mode = 'BOTH'; c.extrude = .55; c.bevel_depth = .95
    else: c.bevel_depth = 1.05; c.use_fill_caps = True
    for pts in rings:
        s = c.splines.new('POLY'); s.points.add(len(pts) - 1); s.use_cyclic_u = closed
        for p, (x, y) in zip(s.points, pts): p.co = (x - 12, 12 - y, 0, 1)
    c.materials.append(m); o = bpy.data.objects.new('c', c); o.location = (*origin, z); sc.collection.objects.link(o)
    o.rotation_euler = (math.radians(-10), math.radians(14), 0)
    if not solid:
        for pts in rings:
            if closed: continue
            for x, y in (pts[0], pts[-1]):  # round ends
                bpy.ops.mesh.primitive_uv_sphere_add(radius=1.05, segments=24, ring_count=12); e = bpy.context.object; e.data.materials.append(m); bpy.ops.object.shade_smooth()
                e.parent = o; e.location = (x - 12, 12 - y, 0)
    return o

def area(pts): return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))) / 2
def inside(p, poly):
    r = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1: r = not r
    return r

for i, (name, nodes) in enumerate(icons.items()):
    at = ((i % COLS) * 30, -(i // COLS) * 30); parts = [q for k, a in nodes for q in points(k, a)]
    solids = [p for p, c in parts if c and area(p) > 14]
    if name == 'settings': curve([p for p, _ in parts], True, at, 0, body, True); continue
    for p, c in parts:
        if c and p in solids and not any(s is not p and area(s) > area(p) and inside(p[0], s) for s in solids): curve([p], True, at, 0, body, True)
        else:
            mid = p[len(p) // 2]; over = any(inside(mid, s) or inside(p[0], s) for s in solids if s is not p)
            o = curve([p], c, at, 0, front if over else line, False)
            if over: o.location += Vector((.35, .25, 1.45)); o.scale = (.98, .98, .6)

def lamp(loc, to, size, power, color):
    l = bpy.data.lights.new('l', 'AREA'); l.size = size; l.energy = power; l.color = color; o = bpy.data.objects.new('l', l); o.location = loc
    o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(o)
mid = (90, -45, 0)
sun = bpy.data.lights.new('s', 'SUN'); sun.energy = 5.2; sun.angle = .25; o = bpy.data.objects.new('s', sun); o.rotation_euler = (math.radians(-38), math.radians(-34), 0); sc.collection.objects.link(o)
lamp((-60, 80, 160), mid, 130, 150000, (1, 1, 1)); lamp((260, -160, 90), mid, 90, 50000, (.45, .8, 1))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.35, .47, .6, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .3
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = COLS * 30; cam.location = (90, -45, 200); cam.data.clip_end = 500
r = sc.render; r.resolution_x, r.resolution_y = COLS * 160, ROWS * 160; r.film_transparent = True; r.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = True
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; r.filepath = sys.argv[2]; bpy.ops.render.render(write_still=True)
