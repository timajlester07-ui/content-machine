"""Shots, the camera and time. A scene file declares lines and shots; this turns any moment into a picture.

A shot is a function of time: it's called again for every frame, and before each call everything goes back to
where it was built, so a shot only says what is different right now. Never keep state between calls.
"""
import json
import math
import os
import sys
from types import SimpleNamespace

import bpy
from mathutils import Vector

from .world import OFFSTAGE, SCENE, Place, R, _linear

FPS = 30
FILM = dict(wide=False, zoom=1.0)   # a sketch for the weekly episode is widescreen (see set_wide)
WIDE_ZOOM = 1.12                     # the sets are built for a tall frame, so a wide one comes in a little closer
GLIDE, WHIP = .30, .14
TAU = 2 * math.pi

SHOTS, SOUNDS, MUSIC = [], [], []
Q = SimpleNamespace()          # every line by its id: Q.n1.t (starts), Q.n1.d (seconds), Q.n1.end
_time = dict(cues=[], end=10)
_now = [0.0]
_shot = [None]
_look = []
_mood = ['day']


# ---------- time helpers for shots ----------
def clamp(v, a=0, b=1):
    return max(a, min(b, v))


def ease(k):
    """0 to 1 with a soft start and stop."""
    k = clamp(k)
    return k * k * (3 - 2 * k)


def pop(k):
    """0 to 1 with a little overshoot, for things that snap into place."""
    k = clamp(k)
    return 1 + 2.9 * (k - 1) ** 3 + 1.9 * (k - 1) ** 2


def drop(k):
    """0 to 1, falling and bouncing twice."""
    k = clamp(k)
    if k < .55:
        return (k / .55) ** 2
    return 1 - abs(math.sin((k - .55) / .45 * TAU)) * .16 * (1 - k) / .45


def lerp(a, b, k):
    return tuple(x + (y - x) * k for x, y in zip(a, b)) if isinstance(a, (tuple, list)) else a + (b - a) * k


def during(start, length, t=None):
    """How far through a stretch of time we are, 0 to 1: ease(during(Q.n2.t, .4)) starts moving when line n2 starts."""
    return clamp(((now() if t is None else t) - start) / length)


def wave(speed=1, size=1, shift=0):
    """A steady back and forth: wave(7, 4) swings 4 either way, 7 is quick."""
    return math.sin(now() * speed + shift) * size


def shake(start, size=1, speed=40, fade=7):
    """A jolt at `start` that dies away: add it to a position or an angle."""
    t = now() - start
    return math.sin(t * speed) * math.exp(-t * fade) * size if t > 0 else 0


def now():
    """Seconds since the video started."""
    return _now[0]


def here():
    return _shot[0].place


def speaking(line):
    c = getattr(Q, line)
    return c.t - .03 < now() < c.end + .03


def loud(line):
    """How loud a line is right now, 0 to about 1 (for mouths and anything that bounces to the voice)."""
    c = getattr(Q, line)
    x = (now() - c.t) * 30
    if not -2 < x < len(c.env) + 2:
        return 0
    g = lambda i: c.env[i] if 0 <= i < len(c.env) else 0
    return sum(w * lerp(g(int(x) + j), g(int(x) + j + 1), x % 1) for j, w in ((-2, .1), (-1, .25), (0, .3), (1, .25), (2, .1)))


# ---------- what a scene file calls ----------
def shot(place, at, how='cut', captions=1330):
    """Decorates a function f(t, k): t is seconds since this shot began, k goes 0 to 1 across it.

    how it begins: 'cut'; 'glide', the camera travels there from the last shot (same place only); 'whip', a fast blurred pan.
    captions is how far down the words sit (of 1920): move them if they'd cover a face or a sign.
    """
    def add(f):
        SHOTS.append(SimpleNamespace(name=f.__name__, place=place if isinstance(place, Place) else Place.all[place], at=max(0, at), how=how, f=f, captions=captions))
        return f
    return add


def set_wide(wide):
    """Widescreen (1920 by 1080) instead of tall. make.py calls this from the job, before the scene file runs."""
    FILM.update(wide=wide, zoom=WIDE_ZOOM if wide else 1.0)


def camera(loc, target, lens=35):
    """Where the camera is, what it looks at, and the lens: 24 is wide, 35 normal, 50 close. Move loc with t for a slow push."""
    _look[:] = [Vector((loc[0] + here().x, loc[1], loc[2])), Vector((target[0] + here().x, target[1], target[2])), lens]


def put(thing, loc, turn=(0, 0, 0), size=None):
    """Place a loose prop (built outside any place) in this shot. A prop you don't put stays off stage."""
    thing.location = (loc[0] + here().x, loc[1], loc[2])
    thing.rotation_euler = [R(a) for a in turn]
    if size is not None:
        thing.scale = (size,) * 3 if isinstance(size, (int, float)) else size


def hold(thing, person, side=1, loc=(0, 0, 0), turn=(0, 0, 0)):
    """Put a loose prop in a hand (side 1 is their left hand, on our right; 0 is the other). Call it after the person's act()."""
    from mathutils import Euler, Matrix
    m = _world(person.hands[side])
    p = m @ Matrix.Translation(Vector(loc)) @ Euler([R(a) for a in turn]).to_matrix().to_4x4()
    thing.location, thing.rotation_euler = p.to_translation(), p.to_euler()


def between_hands(thing, person, ahead=.06, up=0, turn=(0, 0, 0)):
    """Put a loose prop in front of them, between both hands: boxes, phones, a tray."""
    a, b = (_world(h).to_translation() for h in person.hands)
    f = person.g.rotation_euler.z
    thing.location = (a + b) / 2 + Vector((math.sin(f) * ahead, -math.cos(f) * ahead, up))
    thing.rotation_euler = (R(turn[0]), R(turn[1]), f + R(turn[2]))


def _world(o):
    from mathutils import Matrix
    m = Matrix.LocRotScale(o.location, o.rotation_euler, o.scale)
    return _world(o.parent) @ m if o.parent else m


def light(mood):
    """'day' (the default), 'night' (blue and dark, lamps do the work) or 'gold' (sunset)."""
    _mood[0] = mood


def sfx(name, at, gain=1, **kw):
    """A sound at a moment. Names are in sound.py: ding, pop, whoosh, thud, boom, click, ..."""
    SOUNDS.append(dict(name=name, at=at, gain=gain, **kw))


def music(name, start=0, end=None, gain=1):
    """Background music from start to end: sneaky, cozy, tense, sad, hype or silly. Leave gaps: silence is funny."""
    MUSIC.append(dict(name=name, start=start, end=end, gain=gain))




# ---------- the camera, lights and renderer ----------
_cd = bpy.data.cameras.new('camera')
_cam = bpy.data.objects.new('camera', _cd)
SCENE.collection.objects.link(_cam)
SCENE.camera = _cam
_cd.sensor_fit, _cd.sensor_height = 'VERTICAL', 24


def _sun(rot, angle):
    l = bpy.data.lights.new('sun', 'SUN')
    l.angle = R(angle)
    o = bpy.data.objects.new('sun', l)
    SCENE.collection.objects.link(o)
    o.rotation_euler = [R(v) for v in rot]
    return l


_key, _fill = _sun((48, 0, -38), 4), _sun((60, 0, 50), 30)
_sky = bpy.data.worlds.new('sky')
SCENE.world = _sky
_sky.use_nodes = True
_bg = _sky.node_tree.nodes['Background'].inputs
# key light, fill light, sky: (strength, color)
LIGHT = {
    'day': ((3.6, (1, .86, .68)), (.7, (.7, .82, 1)), (.62, (.80, .80, .95))),
    'night': ((1.7, (.66, .74, 1)), (.55, (.6, .68, 1)), (.44, (.46, .53, .98))),
    'gold': ((3.4, (1, .66, .38)), (.6, (1, .7, .8)), (.5, (.95, .72, .78))),
}


def _set_light(mood):
    for l, (e, c) in zip((_key, _fill), LIGHT[mood]):
        if l.energy != e or tuple(l.color) != c:
            l.energy, l.color = e, c
    e, c = LIGHT[mood][2]
    _bg[0].default_value, _bg[1].default_value = (*c, 1), e


def _renderer():
    r, c = SCENE.render, SCENE.cycles
    r.engine, c.device = 'CYCLES', 'CPU'
    c.use_adaptive_sampling, c.adaptive_threshold = True, .05
    c.use_denoising, c.denoising_quality, c.denoising_prefilter = True, 'FAST', 'NONE'
    c.max_bounces, c.diffuse_bounces, c.transparent_max_bounces = 3, 2, 6
    c.caustics_reflective = c.caustics_refractive = False
    r.use_persistent_data = True
    SCENE.view_settings.view_transform, SCENE.view_settings.look = 'Standard', 'None'
    r.image_settings.file_format, r.image_settings.compression = 'PNG', 15
    r.use_motion_blur, r.motion_blur_shutter = True, .5


# ---------- from a moment to a picture ----------
_rest, _movers = {}, []
_cache = {}


def load_time(path):
    """Read the timing the voices step wrote, before the scene file runs (its shots are timed off the lines)."""
    if os.path.exists(path):
        _time.update(json.load(open(path)))
    for c in _time['cues']:
        setattr(Q, c['id'], SimpleNamespace(**c, end=c['t'] + c['d']))
    Q.end = _time['end']


def _read(o):
    return (*o.location, *o.rotation_euler, *o.scale, o.hide_render)


def ready():
    """Call once after the scene file has run: sorts the shots and finds everything that ever moves."""
    _renderer()
    SHOTS.sort(key=lambda s: s.at)
    if not SHOTS:
        raise SystemExit('The scene has no shots.')
    SHOTS[0].at = 0
    for a, b in zip(SHOTS, SHOTS[1:] + [None]):
        a.end = b.at if b else Q.end
        if b and b.how == 'glide' and b.place is not a.place:
            print(f'NOTE {b.name}: a glide needs both shots in the same place, so this is a whip')
            b.how = 'whip'
    SHOTS[0].how = 'cut'
    loose = [o for o in SCENE.collection.objects if o.parent is None and o.type in ('MESH', 'EMPTY', 'FONT')]
    for o in loose:
        o.location = OFFSTAGE
    objs = [o for o in bpy.data.objects if o.type in ('MESH', 'EMPTY', 'FONT', 'CURVE')]
    for o in objs:
        _rest[o] = _read(o)
    found = {}
    t = 0
    while t < Q.end:
        _play(t, _at(t), found)
        for o in objs:
            if o not in found and _read(o) != _rest[o]:
                found[o] = True
        t += 1 / 12
    _movers[:] = list(found)
    return len(objs), len(_movers)


def _reset(movers):
    for o in movers:
        r = _rest[o]
        o.location, o.rotation_euler, o.scale, o.hide_render = r[:3], r[3:6], r[6:9], r[9]


def _play(t, s, movers=None):
    _reset(_movers if movers is None else movers)
    _now[0], _shot[0], _mood[0] = t, s, 'day'
    _look.clear()
    s.f(t - s.at, clamp((t - s.at) / max(.01, s.end - s.at)))
    if not _look:
        raise SystemExit(f'Shot {s.name} never calls camera().')


def _at(t):
    s = SHOTS[0]
    for x in SHOTS:
        if t >= x.at - 1e-9:
            s = x
    return s


def _grab(t, s):
    _play(t, s)
    return {o: (o.location.copy(), Vector(o.rotation_euler), o.scale.copy(), o.hide_render) for o in _movers}, tuple(x.copy() if isinstance(x, Vector) else x for x in _look), _mood[0]


def _near(a, b):
    return Vector([x + TAU * round((y - x) / TAU) for x, y in zip(a, b)])


def _blend(a, b, k):
    out = {}
    for o, x in a[0].items():
        y = b[0][o]
        side = x if k < .5 else y
        # Something that jumps across the room was moved between shots, not animated.
        out[o] = side if (x[0] - y[0]).length > .8 else (x[0].lerp(y[0], k), x[1].lerp(_near(y[1], x[1]), k), x[2].lerp(y[2], k), side[3])
    return out, (a[1][0].lerp(b[1][0], k), a[1][1].lerp(b[1][1], k), lerp(a[1][2], b[1][2], k)), a[2] if k < .5 else b[2]


def _moment(t):
    i = SHOTS.index(_at(t))
    s, st = SHOTS[i], None
    for j in (i, i + 1):  # inside a glide both shots play, and the camera travels from one to the other
        if 0 < j < len(SHOTS) and SHOTS[j].how == 'glide' and SHOTS[j].at - GLIDE * .5 <= t < SHOTS[j].at + GLIDE * .9:
            st = _blend(_grab(t, SHOTS[j - 1]), _grab(t, SHOTS[j]), ease((t - SHOTS[j].at + GLIDE * .5) / (GLIDE * 1.4)))
    st = st or _grab(t, s)
    yaw = 0
    if s.how == 'whip' and t - s.at < WHIP * 1.6:
        yaw += R(30) * (1 - (t - s.at) / (WHIP * 1.6)) ** 2.2
    if i + 1 < len(SHOTS) and SHOTS[i + 1].how == 'whip' and SHOTS[i + 1].at - t < WHIP:
        yaw -= R(30) * (1 - (SHOTS[i + 1].at - t) / WHIP) ** 2.2
    return (*st, yaw)


def _span(t):
    """The stretch between two real breaks: nothing is smoothed across a cut or a whip."""
    a = b = SHOTS.index(_at(t))
    while SHOTS[a].how == 'glide':
        a -= 1
    while b + 1 < len(SHOTS) and SHOTS[b + 1].how == 'glide':
        b += 1
    return SHOTS[a].at, SHOTS[b].end - 1e-4


_WEIGHTS = ((-.05, .12), (-.025, .23), (0, .30), (.025, .23), (.05, .12))


def _smooth(t):
    """A short running average, so every start and stop is soft."""
    key = round(t * 1000)
    if key in _cache:
        return _cache[key]
    lo, hi = _span(t)
    c = _moment(t)
    acc = {o: [Vector((0, 0, 0)), Vector((0, 0, 0)), Vector((0, 0, 0)), 0] for o in c[0]}
    look = [Vector((0, 0, 0)), Vector((0, 0, 0)), 0]
    for d, w in _WEIGHTS:
        f = c if d == 0 else _moment(clamp(t + d, lo, hi))
        for o, v in f[0].items():
            m = c[0][o]
            if (v[0] - m[0]).length <= .8:
                a = acc[o]
                a[0] += v[0] * w
                a[1] += _near(v[1], m[1]) * w
                a[2] += v[2] * w
                a[3] += w
        look[0] += f[1][0] * w
        look[1] += f[1][1] * w
        look[2] += f[1][2] * w
    out = {o: (a[0] / a[3], a[1] / a[3], a[2] / a[3], c[0][o][3]) for o, a in acc.items()}, look, c[3], c[2]
    if len(_cache) > 8:
        _cache.clear()
    _cache[key] = out
    return out


def _aim(look, yaw):
    d = look[1] - look[0]
    q = d.to_track_quat('-Z', 'Y').to_euler()
    return look[0], Vector((q.x, q.y, q.z + yaw)), look[2], d.length


_keyed = set()


def _key_blur(o, places):
    for f, (l, r) in enumerate(places):
        o.location, o.rotation_euler = l, r
        o.keyframe_insert('location', frame=f)
        o.keyframe_insert('rotation_euler', frame=f)
    _keyed.add(o)


def _pose(t, blur=True):
    lo, hi = _span(t)
    st = [_smooth(clamp(t + d / FPS, lo, hi)) for d in (-1, 0, 1)]
    mid = st[1]
    for o in _keyed:
        o.animation_data_clear()
    _keyed.clear()
    _set_light(mid[3])
    place = _at(t).place
    for p in Place.all.values():
        p.col.hide_render = p is not place
    for o, (l, r, s, hide) in mid[0].items():
        o.scale, o.hide_render, o.location, o.rotation_euler = s, hide, l, r
        if blur:
            v = [(x[0][o][0], _near(x[0][o][1], r)) for x in st]
            if max((a[0] - l).length + (a[1] - r).length for a in v) > .004 and all((a[0] - l).length < .8 for a in v):
                _key_blur(o, v)
    c = [_aim(x[1], x[2]) for x in st]
    _cd.lens = c[1][2] * FILM['zoom']
    _cd.dof.use_dof, _cd.dof.focus_distance, _cd.dof.aperture_fstop = True, c[1][3], 2.2
    _cam.location, _cam.rotation_euler = c[1][0], c[1][1]
    if blur:
        _key_blur(_cam, [(x[0], _near(x[1], c[1][1])) for x in c])
    SCENE.frame_set(1)


def render(t, path, width, height, samples=6, blur=True):
    _pose(t, blur)
    SCENE.render.resolution_x, SCENE.render.resolution_y = width, height
    SCENE.cycles.samples = samples
    SCENE.render.use_motion_blur = blur
    SCENE.render.filepath = os.path.abspath(path)
    sys.stdout.flush()
    keep, hush = os.dup(1), os.open(os.devnull, os.O_WRONLY)  # Blender prints a line for every picture
    os.dup2(hush, 1)
    try:
        bpy.ops.render.render(write_still=True)
    finally:
        os.dup2(keep, 1)
        os.close(keep)
        os.close(hush)
