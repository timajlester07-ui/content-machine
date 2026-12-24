"""The 3D world: shapes, colors and places. Low poly on purpose.

Units are meters, z is up, and the camera looks from -y toward +y, so "in front" is a smaller y.
Every angle in the kit is in degrees. A color is '#rrggbb' or a mat(...).
"""
import math
import os
import random

import bmesh
import bpy
from mathutils import Vector

R = math.radians
INK = '#231a2e'
CREAM = '#fbf1da'
PAL = ['#e87f9f', '#f2c14e', '#7f78c9', '#6fbf87', '#ee8a55', '#f3e6cf', '#58aeb8']
OFFSTAGE = (0, -60, -20)

bpy.ops.wm.read_factory_settings(use_empty=True)
SCENE = bpy.context.scene


class Place:
    """A set with its own corner of the world. Only the place a shot happens in gets rendered.

    with Place('kitchen') as kitchen:      # shapes made in here belong to it, measured from its middle
        box((4, .1, 3), (0, 2, 1.5), '#4aa6a4')
    """
    all = {}
    here = None

    def __init__(self, name):
        self.name, self.x = name, 40 * len(Place.all)
        self.col = bpy.data.collections.new(name)
        SCENE.collection.children.link(self.col)
        self.root = bpy.data.objects.new(name, None)
        self.root.location = (self.x, 0, 0)
        self.col.objects.link(self.root)
        Place.all[name] = self

    def __enter__(self):
        self.before, Place.here = Place.here, self
        return self

    def __exit__(self, *_):
        Place.here = self.before


def _add(o, loc, rot, parent):
    here = Place.here
    (here.col if here else SCENE.collection).objects.link(o)
    o.location = loc
    o.rotation_euler = [R(a) for a in rot]
    o.parent = parent or (here.root if here else None)
    return o


# ---------- colors ----------
_mats = {}


def _linear(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4) for x in c] + [1]


def mat(color, rough=.75, glow=0, alpha=1):
    """A material. glow makes it light up (screens, lamps); alpha below 1 is glass."""
    if not isinstance(color, str):
        return color
    k = (color, rough, glow, alpha)
    if k not in _mats:
        m = bpy.data.materials.new(color)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = _linear(color)
        b.inputs['Roughness'].default_value = rough
        if glow:
            b.inputs['Emission Color'].default_value = _linear(color)
            b.inputs['Emission Strength'].default_value = glow
        if alpha < 1:
            b.inputs['Alpha'].default_value = alpha
        _mats[k] = m
    return _mats[k]


# ---------- shapes ----------
def _mesh(bm, color, loc, rot, parent, name):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat(color))
    return _add(bpy.data.objects.new(name, me), loc, rot, parent)


def group(loc=(0, 0, 0), parent=None, rot=(0, 0, 0)):
    """An invisible handle. Put shapes in it (parent=) to move, turn or scale them together."""
    return _add(bpy.data.objects.new('group', None), loc, rot, parent)


def box(size, loc, color, parent=None, bev=.03, seg=1, taper=1, rot=(0, 0, 0)):
    """A box with soft edges. taper below 1 narrows the top."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = taper if v.co.z > 0 else 1
        v.co = Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2]))
    if bev:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bev, min(size) * .45), segments=seg, profile=.5, affect='EDGES')
    return _mesh(bm, color, loc, rot, parent, 'box')


def cone(r1, r2, h, loc, color, parent=None, n=10, rot=(0, 0, 0)):
    """A cylinder or cone standing up: r1 at the bottom, r2 at the top. rot=(90, 0, 0) faces the camera."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r1, radius2=r2, depth=h)
    return _mesh(bm, color, loc, rot, parent, 'cone')


def ball(r, loc, color, parent=None, sub=1, squash=(1, 1, 1), rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    for v in bm.verts:
        v.co = Vector([a * b for a, b in zip(v.co, squash)])
    return _mesh(bm, color, loc, rot, parent, 'ball')


def flat(points, loc, color, parent=None, thick=.02, rot=(0, 0, 0)):
    """A cut-out shape facing the camera: points are (x, z), in order around the edge."""
    bm = bmesh.new()
    a = [bm.verts.new((x, -thick / 2, z)) for x, z in points]
    b = [bm.verts.new((x, thick / 2, z)) for x, z in points]
    n = len(points)
    bm.faces.new(a)
    bm.faces.new(b[::-1])
    for i in range(n):
        bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _mesh(bm, color, loc, rot, parent, 'flat')


def oval(rx, rz, n=12, a0=0, a1=360):
    """Points for flat(): an oval, or part of one from angle a0 to a1."""
    k = n if a1 - a0 == 360 else n + 1
    return [(rx * math.cos(R(a0 + (a1 - a0) * i / n)), rz * math.sin(R(a0 + (a1 - a0) * i / n))) for i in range(k)]


def curve(w, h, t, n=7):
    """Points for flat(): a bent strip 2w wide. h above 0 is a smile, below 0 a frown."""
    top = [(-w + 2 * w * i / n, h * ((2 * i / n - 1) ** 2)) for i in range(n + 1)]
    return [(x, z + t / 2) for x, z in top] + [(x, z - t / 2) for x, z in top[::-1]]


_font = None


def text(s, size, loc, color, parent=None, rot=(90, 0, 0), deep=.008):
    """Raised letters, centered on loc and facing the camera. Keep signs short: they're read in a second."""
    global _font
    if _font is None:
        _font = bpy.data.fonts.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lilita-one.woff'))
    cu = bpy.data.curves.new('text', 'FONT')
    cu.body, cu.size, cu.font, cu.align_x, cu.align_y, cu.extrude = s, size, _font, 'CENTER', 'CENTER', deep
    cu.materials.append(mat(color))
    return _add(bpy.data.objects.new('text', cu), loc, rot, parent)


def lamp(loc, color='#ffd9a0', power=40, size=.3, parent=None):
    """A light that belongs to a place. It's on in every shot there, so keep it for night sets and glows."""
    l = bpy.data.lights.new('lamp', 'POINT')
    l.energy, l.color, l.shadow_soft_size = power, _linear(color)[:3], size
    return _add(bpy.data.objects.new('lamp', l), loc, (0, 0, 0), parent)


def room(wall='#4aa6a4', floor='#b9774a', trim='#f3e6cf', width=9, boards=True, back=2.25):
    """A back wall and a floor. Actors stand around y=0 to 1; the wall is at y=back."""
    box((width, .1, 5), (0, back, 2.5), wall, None, 0)
    if trim:
        box((width, .06, .2), (0, back - .07, .1), trim, None, .01)
    box((width, 9, .1), (0, back - 4.45, -.05), floor, None, 0)
    if boards:
        dark = '#%02x%02x%02x' % tuple(int(int(floor[i:i + 2], 16) * .76) for i in (1, 3, 5))
        for i in range(-6, 7):
            box((.012, 9, .004), (i * .62, back - 4.45, .001), dark, None, 0)


def pick(seed):
    """Your own random numbers, the same every time (a scene must look the same on every frame)."""
    return random.Random(seed)
