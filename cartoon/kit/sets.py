"""Ready-made places and props. Each set makes a Place and returns the parts a shot can move, plus .place.

    room1 = bedroom()              @shot(room1.place, at=0)
Where people fit is in each set's note. Build your own the same way: with Place('bus') as p: ...
"""
import math
from types import SimpleNamespace

from .people import Face, _shade
from .world import CREAM, INK, PAL, Place, R, ball, box, cone, curve, flat, group, lamp, mat, oval, pick, room, text


def _set(place, **parts):
    return SimpleNamespace(place=place, **parts)


# ---------- props: build them outside a place, then put(), hold() or between_hands() them in a shot ----------
def shirt(c, parent=None, loc=(0, 0, 0), size=1, sale=False):
    g = group(loc, parent)
    pts = [(-.09, .2), (-.19, .17), (-.32, .03), (-.23, -.05), (-.17, 0), (-.17, -.3), (.17, -.3), (.17, 0), (.23, -.05), (.32, .03), (.19, .17), (.09, .2), (.04, .16), (-.04, .16)]
    flat([(x * size, z * size) for x, z in pts], (0, 0, 0), c, g, .05)
    if sale:
        k = group((0, -.05, -.06 * size), g)
        flat([(-.27, .1), (-.2, .17), (.27, .17), (.27, -.17), (-.2, -.17), (-.27, -.1)], (0, 0, 0), '#e8303f', k, .02)
        flat(oval(.022, .022, 8), (-.215, -.012, 0), '#ffffff', k, .01)
        text('SALE', .215, (.035, -.014, 0), '#ffffff', k)
    return g


def hoodie(c, parent=None, loc=(0, 0, 0), size=1, print=None):
    """A hoodie on nobody, .8 m tall, centered on its chest."""
    g = group(loc, parent)
    s = size
    pts = [(-.11, .24), (-.24, .2), (-.36, -.08), (-.4, -.3), (-.28, -.33), (-.22, -.06), (-.22, -.4), (.22, -.4), (.22, -.06), (.28, -.33), (.4, -.3), (.36, -.08), (.24, .2), (.11, .24)]
    flat([(x * s, z * s) for x, z in pts], (0, 0, 0), c, g, .1 * s)
    box((.3 * s, .16 * s, .22 * s), (0, .03 * s, .3 * s), c, g, .07 * s, 2)
    flat(oval(.1 * s, .085 * s, 10), (0, -.055 * s, .3 * s), _shade(c, .55), g, .01)
    flat([(-.15 * s, -.11 * s), (.15 * s, -.11 * s), (.19 * s, -.27 * s), (-.19 * s, -.27 * s)], (0, -.055 * s, 0), _shade(c, .84), g, .012)
    for q in (-1, 1):
        box((.012 * s, .012 * s, .15 * s), (q * .05 * s, -.06 * s, .13 * s), CREAM, g, .003)
    if print:
        text(print, .11 * s, (0, -.058 * s, .02 * s), CREAM, g, deep=.004)
    return g


def hanger(parent=None, loc=(0, 0, 0), color='#c98b52'):
    """A hanger, hung from its hook: loc is where it meets the rail. Turn it about y to swing it."""
    g = group(loc, parent)
    flat([(-.22, -.2), (0, -.09), (.22, -.2), (.22, -.225), (-.22, -.225)], (0, 0, 0), color, g, .02)
    cone(.008, .008, .1, (0, 0, -.045), '#8d8aa5', g, 6)
    flat(oval(.035, .035, 8, -60, 200) + oval(.022, .022, 8, -60, 200)[::-1], (0, 0, 0), '#8d8aa5', g, .012)
    return g


def phone(screen='#bfe4ff', words=None, parent=None, loc=(0, 0, 0), size=1):
    """A phone with its screen facing the camera. words shows short text on it."""
    g = group(loc, parent)
    box((.16 * size, .02, .31 * size), (0, 0, 0), INK, g, .012)
    box((.14 * size, .006, .27 * size), (0, -.012, 0), mat(screen, .4, .9), g, 0)
    if words:
        text(words, .045 * size, (0, -.018, .02 * size), INK, g, deep=.001)
    return g


def mug(c='#e8604c', parent=None, loc=(0, 0, 0)):
    g = group(loc, parent)
    cone(.055, .06, .12, (0, 0, .06), c, g, 10)
    cone(.048, .048, .01, (0, 0, .118), '#5a3a2a', g, 10)
    box((.02, .02, .07), (.075, 0, .06), c, g, .006)
    return g


def fries(parent=None, loc=(0, 0, 0), n=11):
    """A carton of fries. .each is the list of fries, so they can vanish one by one."""
    g, rnd = group(loc, parent), pick(6)
    flat([(-.1, 0), (.1, 0), (.13, .17), (-.13, .17)], (0, 0, 0), '#e8303f', g, .09)
    g2 = [box((.022, .022, .2), (-.1 + .2 * i / (n - 1), rnd.uniform(-.02, .025), .2 + rnd.uniform(-.03, .04)), '#f7cf5a', g, .004, rot=(rnd.uniform(-8, 8), rnd.uniform(-12, 12), 0)) for i in range(n)]
    return SimpleNamespace(g=g, each=g2)


def clipboard(words='SIGN HERE', parent=None, loc=(0, 0, 0)):
    g = group(loc, parent)
    box((.3, .02, .4), (0, 0, 0), '#a86a3f', g, .01)
    box((.26, .008, .34), (0, -.013, -.015), '#ffffff', g, 0)
    box((.1, .03, .04), (0, -.015, .185), '#8d8aa5', g, .008)
    text(words, .042, (0, -.02, .11), INK, g, deep=.001)
    for i in range(4):
        box((.2, .004, .008), (0, -.018, .05 - i * .05), '#9aa3b5', g, 0)
    return g


def carton(size=(.4, .3, .3), c='#c9a26a', words=None, parent=None, loc=(0, 0, 0)):
    """A cardboard box sitting on loc."""
    g = group(loc, parent)
    box(size, (0, 0, size[2] / 2), c, g, .01)
    box((size[0] * .16, size[1] + .006, .004), (0, 0, size[2] + .002), '#e6d3a8', g, 0)
    if words:
        text(words, size[2] * .28, (0, -size[1] / 2 - .008, size[2] * .5), INK, g, deep=.002)
    return g


def dumbbell(c='#4b4470', parent=None, loc=(0, 0, 0), size=1):
    g = group(loc, parent)
    cone(.018 * size, .018 * size, .3 * size, (0, 0, 0), '#b9bccb', g, 8, (0, 90, 0))
    for q in (-1, 1):
        cone(.07 * size, .07 * size, .09 * size, (q * .15 * size, 0, 0), c, g, 6, (0, 90, 0))
    return g


def barbell(plates=2, c='#e8303f', parent=None, loc=(0, 0, 0)):
    """A 2 m bar with this many plates a side."""
    g = group(loc, parent)
    cone(.018, .018, 2.1, (0, 0, 0), '#c9ccd8', g, 8, (0, 90, 0))
    for q in (-1, 1):
        for i in range(plates):
            cone(.21, .21, .05, (q * (.7 + i * .065), 0, 0), c if i % 2 == 0 else INK, g, 16, (0, 90, 0))
            cone(.08, .08, .056, (q * (.7 + i * .065), 0, 0), '#c9ccd8', g, 10, (0, 90, 0))
    return g


def plant(parent=None, loc=(0, 0, 0), size=1):
    g = group(loc, parent)
    cone(.12 * size, .16 * size, .24 * size, (0, 0, .12 * size), '#e8604c', g, 9)
    for i in range(7):
        a = i * 360 / 7
        flat([(0, 0), (.07 * size, .22 * size), (0, .52 * size), (-.07 * size, .22 * size)], (0, 0, .22 * size), '#4f9d69' if i % 2 else '#6fbf87', g, .012, (18 + 6 * (i % 3), 0, a))
    return g


def clock(loc, size=1, parent=None, face=True, c='#e8604c'):
    """A wall clock that can feel things. .time(h, m) sets the hands; .face.feel('smug', say='n3')."""
    g = group(loc, parent)
    cone(.40 * size, .40 * size, .12, (0, 0, 0), c, g, 16, (90, 0, 0))
    cone(.33 * size, .33 * size, .03, (0, -.06, 0), CREAM, g, 16, (90, 0, 0))
    for i in range(12):
        a = i * math.pi / 6
        box((.022, .012, .05 if i % 3 else .08), (math.sin(a) * .275 * size, -.08, math.cos(a) * .275 * size), INK, g, 0, rot=(0, i * 30, 0))
    f = Face(g, -.085, 1.35 * size, .095 * size, .075 * size, mouth_z=-.13 * size, brow_w=.045) if face else None
    hour, minute = group((0, -.10, 0), g), group((0, -.115, 0), g)
    box((.032, .014, .15 * size), (0, 0, .075 * size), INK, hour, .004)
    box((.022, .014, .25 * size), (0, 0, .125 * size), INK, minute, .004)
    cone(.035, .035, .04, (0, -.12, 0), c, g, 10, (90, 0, 0))

    def time(h, m):
        minute.rotation_euler.y = m / 60 * 2 * math.pi
        hour.rotation_euler.y = (h % 12 + m / 60) / 12 * 2 * math.pi
    return SimpleNamespace(g=g, face=f, time=time, hour=hour, minute=minute)


def window(loc, w=1.1, h=1.2, sky='#bfe4ff', parent=None, moon=False, curtain=None):
    g = group(loc, parent)
    box((w + .14, .1, h + .14), (0, 0, 0), CREAM, g, .02)
    box((w, .02, h), (0, -.055, 0), mat(sky, .9, .5), g, 0)
    box((.05, .04, h), (0, -.07, 0), CREAM, g, .005)
    box((w, .04, .05), (0, -.07, 0), CREAM, g, .005)
    if moon:
        flat(oval(.13, .13, 14), (w * .22, -.068, h * .22), mat('#ffe9a8', .5, 2), g, .01)
        for x, z in ((-.3, .3), (-.38, -.1), (.08, -.3), (.36, -.22)):
            flat(oval(.014, .014, 5), (x * w, -.068, z * h), mat('#ffe9a8', .5, 3), g, .01)
    if curtain:
        for q in (-1, 1):
            for i in range(3):
                box((.13, .06, h + .3), (q * (w / 2 + .1 - i * .11), -.1 - .02 * (i % 2), -.02), curtain if i % 2 else _shade(curtain, .9), g, .02)
        box((w + .5, .05, .05), (0, -.11, h / 2 + .16), '#8a5233', g, .01)
    return g


def frame(loc, w=.5, h=.4, c='#8a5233', art='#58aeb8', words=None, parent=None):
    g = group(loc, parent)
    box((w, .04, h), (0, 0, 0), c, g, .01)
    box((w - .08, .02, h - .08), (0, -.02, 0), art, g, 0)
    if words:
        text(words, min(h * .32, w * 1.3 / max(4, max(len(x) for x in words.split('\n')))), (0, -.035, 0), CREAM if art != CREAM else INK, g, deep=.004)
    return g


def door(loc, c='#e8604c', w=.95, h=2.15, parent=None, words=None):
    """A door in a wall. .swing.rotation_euler.z (radians) or open(deg) opens it."""
    g = group(loc, parent)
    box((w + .2, .14, h + .1), (0, .02, h / 2 + .05), CREAM, g, .02)
    box((w, .06, h), (0, -.03, h / 2), INK, g, 0)
    s = group((-w / 2, -.07, 0), g)
    box((w, .06, h), (w / 2, 0, h / 2), c, s, .015)
    for z in (h * .28, h * .7):
        box((w * .66, .02, h * .3), (w / 2, -.035, z), _shade(c, .88), s, .015)
    ball(.045, (w * .88, -.075, h * .47), '#f2c14e', s, 1)
    if words:
        text(words, .13, (w / 2, -.055, h * .9), CREAM, s)

    def open(deg):
        s.rotation_euler.z = -R(deg)
    return SimpleNamespace(g=g, swing=s, open=open)


# ---------- places ----------
def _shelf(x, z, w, seed):
    rnd = pick(seed)
    box((w, .34, .05), (x, 2.02, z), '#8a5233', None, .01)
    k = x - w / 2 + .1
    while k < x + w / 2 - .12:
        ww, h, c = rnd.uniform(.13, .22), rnd.uniform(.18, .36), rnd.choice(PAL)
        m, f = k + ww / 2, rnd.random()
        if f > .35:
            box((ww, .18, h), (m, 2.0, z + .025 + h / 2), c, None, .02)
        else:
            cone(ww * .5, ww * .5, h, (m, 2.0, z + .025 + h / 2), c, None, 9)
            cone(ww * .36, ww * .36, .05, (m, 2.0, z + .05 + h), CREAM, None, 9)
        if rnd.random() > .4:
            fy = 1.895 if f > .35 else 2.0 - ww * .5
            for q in (-1, 1):
                flat(oval(.012, .016, 6), (m + q * .032, fy, z + .03 + h * .6), INK, None, .012)
            box((.03, .012, .008), (m, fy, z + .03 + h * .6 - .05), INK, None, 0)
        k += ww + .035


def store(name='store'):
    """The shop: a counter across the middle with a register, shelves and a clock, both with faces.
    Staff stand behind it at (-1.2 to .4, .75); customers in front at (x, -.7). Counter top z=1.03.
    Wide: camera((0, -4.9, 1.9), (0, .7, 1.66), 25). One person: camera((0, -2.1, 1.7), (-.1, .7, 1.62), 38)."""
    with Place(name) as p:
        room()
        _shelf(1.28, 2.02, 1.5, 11)
        _shelf(1.28, 1.38, 1.5, 5)
        _shelf(-1.35, 1.45, 1.3, 8)
        box((1.25, .08, .5), (1.05, 2.14, 2.95), '#e8604c', None, .03)
        text('STUFF', .27, (1.05, 2.09, 3.03), CREAM)
        text('& MORE STUFF', .125, (1.05, 2.09, 2.82), CREAM)
        c = clock((-.72, 2.12, 2.62))
        box((4.4, .7, .08), (0, 0, .99), '#e9bd7c', None, .02)
        box((4.3, .58, .96), (0, .02, .48), '#c4613c', None, .01)
        for i in range(-4, 5):
            box((.40, .03, .7), (i * .47, -.275, .48), '#d97a4c', None, .012)
        reg = group((.98, 0, 1.03))
        box((.6, .48, .17), (0, 0, .085), '#2f8f83', reg, .02)
        box((.16, .03, .05), (0, -.25, .085), '#f2c14e', reg, .01)
        box((.54, .4, .26), (0, .03, .29), '#3fb5a5', reg, .03, taper=.86)
        for r in range(2):
            for i in range(5):
                box((.06, .03, .045), (-.16 + i * .08, -.165, .24 + r * .075), '#e8604c' if (i + r) % 4 == 3 else CREAM, reg, .008)
        rh = group((0, .03, .56), reg, (-6, 0, 0))
        box((.6, .2, .34), (0, 0, 0), '#3fb5a5', rh, .05)
        box((.5, .03, .25), (0, -.1, 0), '#1f2c49', rh, .02)
        rf = Face(rh, -.122, 1.35, .11, .03, '#d9fff6', mouth_z=-.075)
        c.time(8, 58)
    return _set(p, clock=c, register=reg, register_head=rh, register_face=rf)


def shopdoor(name='shopdoor', words='OPEN'):
    """The shop's glass door from inside, night street behind it. People walk in at (0, 1.5), from (0, 3) outside.
    camera((0, -3.2, 1.62), (0, 1.8, 1.62), 30). .open(80) swings the door, .bell is the bell over it."""
    with Place(name) as p:
        for q in (-1, 1):
            box((3.2, .1, 5), (q * 2.45, 2.25, 2.5), '#4aa6a4', None, 0)
            box((.14, .2, 2.75), (q * .9, 2.2, 1.37), CREAM, None, .02)
            box((3, .06, .2), (q * 2.45, 2.18, .1), CREAM, None, .01)
        box((1.7, .1, 2.3), (0, 2.25, 3.85), '#4aa6a4', None, 0)
        box((9, 9, .1), (0, -2.2, -.05), '#b9774a', None, 0)
        box((9, 8, .1), (0, 6.3, -.06), '#58617f', None, 0)
        box((14, .1, 8), (0, 8, 3), mat('#27356b', .9, .35), None, 0)
        box((1.94, .2, .16), (0, 2.2, 2.76), CREAM, None, .02)
        rnd = pick(3)
        for _ in range(26):
            flat(oval(.03, .03, 6), (rnd.uniform(-3, 3), 7.9, rnd.uniform(2.2, 6)), mat('#ffe9a8', .5, 3), None)
        flat(oval(.42, .42, 14), (.9, 7.85, 4.3), mat('#ffe9a8', .5, 2.5), None)
        s = group((-.82, 2.2, 0))
        for z, h in ((2.58, .16), (.17, .3)):
            box((1.62, .07, h), (.81, 0, z), '#e8604c', s, .015)
        for x in (.07, 1.55):
            box((.13, .07, 2.5), (x, 0, 1.35), '#e8604c', s, .015)
        box((1.5, .02, 2.3), (.81, 0, 1.4), mat('#bfe4ff', .1, 0, .16), s, 0)
        box((.55, .05, .26), (.81, -.05, 1.95), CREAM, s, .02)
        text(words, .18, (.81, -.082, 1.95), '#2f8f83', s)
        bell = group((0, 2.02, 2.98))
        cone(.13, .05, .15, (0, 0, -.09), '#f2c14e', bell, 10)
        ball(.035, (0, 0, -.18), '#e8604c', bell)

    def open(deg):
        s.rotation_euler.z = R(deg)
    return _set(p, door=s, bell=bell, open=open)


def bedroom(name='bedroom', wall='#7f8fd0', quilt='#e8604c', night=False):
    """A bed against the back wall on the right, a nightstand and lamp left of it, a window and a rug.
    Stand at (-1.1 to .5, .3).
    Two standing: at(-.62, .35, 20) and at(.42, .35, -16) with camera((-.1, -4.2, 1.6), (-.1, .4, 1.22), 31).
    Two on the bed: at(.56, -.3) and at(1.34, -.3), .sit(.60), camera((.95, -4.0, 1.55), (.95, .2, 1.14), 32).
    night=True puts the moon in the window and turns the lamp on: use light('night') in those shots."""
    with Place(name) as p:
        room(wall, '#a8754c')
        box((3.4, 2.2, .02), (-.3, .1, .01), '#f3e6cf', None, .01)
        box((3.0, 1.8, .02), (-.3, .1, .018), '#58aeb8', None, .01)
        bed = group((.95, 1.0, 0))
        box((1.7, .12, 1.15), (0, 1.12, .57), '#8a5233', bed, .04)
        box((1.6, 2.2, .3), (0, 0, .2), '#8a5233', bed, .03)
        box((1.56, 2.14, .24), (0, 0, .43), '#fbf1da', bed, .07, 2)
        for q in (-1, 1):
            box((.62, .4, .18), (q * .37, .78, .62), '#ffffff', bed, .08, 2, rot=(12, 0, 0))
        q_ = group((0, -.3, .55), bed)
        box((1.66, 1.56, .12), (0, 0, 0), quilt, q_, .05, 2)
        for i in range(3):
            for j in range(3):
                box((.4, .38, .02), (-.5 + i * .5, -.5 + j * .5, .062), _shade(quilt, 1.12 if (i + j) % 2 else .88), q_, .008)
        stand = group((-.35, 1.85, 0))
        box((.5, .45, .55), (0, 0, .28), '#8a5233', stand, .02)
        box((.4, .02, .18), (0, -.23, .36), '#a86a3f', stand, .01)
        ball(.025, (0, -.25, .36), '#f2c14e', stand)
        cone(.09, .05, .06, (0, 0, .58), '#f2c14e', stand, 9)
        cone(.02, .02, .22, (0, 0, .7), '#f2c14e', stand, 7)
        cone(.19, .12, .24, (0, 0, .9), mat('#ffd98a', .8, 2.2 if night else .25), stand, 10)
        win = window((-1.45, 2.18, 1.75), sky='#27356b' if night else '#bfe4ff', moon=night, curtain='#f2c14e')
        frame((.6, 2.18, 1.95), .5, .62, art='#e87f9f')
        frame((1.25, 2.18, 1.88), .56, .44, art='#6fbf87')
        if night:
            lamp((-.35, 1.5, 1.05), '#ffc773', 45)
            lamp((-.9, -1.6, 2.1), '#ffcf8f', 38, .6)
    return _set(p, bed=bed, quilt=q_, nightstand=stand, window=win)


def closet(name='closet', c='#8a5233', inside='#5a3a2a', glow=False, wall='#7f8fd0'):
    """An open wardrobe with a rail to hang things on: rail at (-.85 to .85, 1.75, 1.95), shelf on top, floor inside z=.12.
    Hang a hoodie by putting it at (x, 1.75, 1.6), turned (0, 0, 70) so it hangs side-on. .left and .right are the doors: open(110).
    camera((0, -3.5, 1.5), (0, 1.6, 1.38), 30). Someone in front of it: at(-.44, .3) with the camera at x=.05."""
    with Place(name) as p:
        room(wall, '#a8754c')
        box((2.1, .06, 2.5), (0, 2.1, 1.25), mat('#ffd98a', .9, .55) if glow else inside, None, 0)
        for q in (-1, 1):
            box((.1, .75, 2.55), (q * 1.05, 1.78, 1.27), c, None, .02)
        for z in (.06, 2.2, 2.55):
            box((2.2, .75, .1), (0, 1.78, z), c, None, .02)
        cone(.02, .02, 2.05, (0, 1.75, 1.97), '#c9ccd8', None, 8, (0, 90, 0))
        doors = {}
        for q, side in ((-1, 'left'), (1, 'right')):
            s = group((q * 1.08, 1.4, 0))
            box((1.02, .06, 2.4), (-q * .51, 0, 1.27), _shade(c, 1.1), s, .02)
            box((.76, .02, 2.0), (-q * .51, -.035, 1.27), _shade(c, .95), s, .02)
            ball(.035, (-q * .93, -.07, 1.25), '#f2c14e', s)
            doors[side] = s
        carton((.5, .34, .24), words=None, loc=(-.55, 1.75, 2.6))
        carton((.38, .34, .3), '#e87f9f', loc=(.5, 1.75, 2.6))
        if glow:
            lamp((0, 1.3, 2.05), '#ffd98a', 12, .5)

    def open(deg):
        doors['left'].rotation_euler.z = -R(deg)
        doors['right'].rotation_euler.z = R(deg)
    return _set(p, open=open, **doors)


def living(name='living', wall='#e0a45c', couch='#58aeb8', night=False):
    """A living room: couch in the middle, coffee table, lamp, plant, window, and a thermostat with a face on the wall.
    Sit: at(-.6 or .0 or .6, .75).sit(.5). Stand at (x, -.6) in front, or (±1.9, .9) beside it.
    Wide: camera((0, -4.8, 1.75), (0, .9, 1.15), 27).
    Thermostat with someone at(-1.0, .9, -30): camera((-.9, -3.4, 1.7), (-1.1, 1.0, 1.35), 30). Thermostat close: camera((-1.7, .3, 1.75), (-1.7, 2.1, 1.75), 40)."""
    with Place(name) as p:
        room(wall, '#a8754c')
        box((3.6, 2.1, .02), (0, .2, .012), '#c4613c', None, .01)
        box((3.2, 1.7, .02), (0, .2, .02), '#e8a04c', None, .01)
        sofa = group((0, 1.2, 0))
        box((2.5, .85, .36), (0, 0, .27), _shade(couch, .9), sofa, .06, 2)
        box((2.5, .28, .85), (0, .38, .6), couch, sofa, .1, 2)
        for q in (-1, 1):
            box((.3, .9, .62), (q * 1.25, 0, .36), couch, sofa, .1, 2)
            box((1.08, .72, .16), (q * .55, -.06, .47), _shade(couch, 1.12), sofa, .06, 2)
            box((.36, .14, .36), (q * .92, .14, .7), '#f2c14e' if q < 0 else '#e87f9f', sofa, .06, 2, rot=(-14, q * 10, 0))
        table = group((0, -.25, 0))
        box((1.3, .6, .07), (0, 0, .4), '#8a5233', table, .02)
        for a in (-1, 1):
            for b in (-1, 1):
                box((.07, .07, .38), (a * .55, b * .22, .19), '#6f4128', table, .01)
        fl = group((1.95, 1.75, 0))
        cone(.16, .14, .04, (0, 0, .02), INK, fl, 10)
        cone(.018, .018, 1.6, (0, 0, .8), INK, fl, 7)
        cone(.26, .16, .32, (0, 0, 1.68), mat('#ffd98a', .8, 2.4 if night else .3), fl, 10)
        plant(None, (-2.15, 1.7, 0), 1.5)
        window((1.0, 2.18, 1.95), 1.0, 1.0, '#27356b' if night else '#bfe4ff', moon=night)
        frame((-.55, 2.18, 1.98), .7, .5, art='#7f78c9')
        th = group((-1.7, 2.15, 1.75))
        box((.42, .1, .5), (0, 0, 0), CREAM, th, .04)
        box((.3, .03, .16), (0, -.05, .13), mat('#cfe9d6', .5, .4), th, .01)
        deg = text('72', .13, (0, -.075, .13), INK, th)
        tf = Face(th, -.055, .85, .075, -.05, mouth_z=-.13, brow_w=.05)
        if night:
            lamp((1.8, 1.2, 1.7), '#ffc773', 60)
            lamp((.9, -1.8, 2.2), '#ffcf8f', 38, .6)
    return _set(p, sofa=sofa, table=table, thermostat=th, thermostat_face=tf, degrees=deg)


def kitchen(name='kitchen', wall='#8fc7a5', night=False):
    """Cabinets, stove, sink and a fridge that opens, with a small table in front on the left.
    Stand at (-.2 to 1, .9) by the counter, or beside the table at (-1.2, .5). Counter top z=.95; table top z=.78 around (-1.3, -.1).
    .fridge.open(100) opens it (it glows inside). Wide: camera((.3, -4.6, 1.75), (.35, .9, 1.25), 27). Fridge: camera((1.5, -2.6, 1.5), (1.6, 1.5, 1.2), 32)."""
    with Place(name) as p:
        room(wall, '#d9c3a0', boards=False)
        for i in range(-6, 7):
            for j in range(-4, 4):
                if (i + j) % 2:
                    box((.6, .6, .004), (i * .6, j * .6, .001), '#c4a57c', None, 0)
        box((2.9, .62, .9), (-.45, 1.9, .45), '#e8604c', None, .02)
        box((3.0, .7, .06), (-.45, 1.88, .93), CREAM, None, .015)
        for i in range(5):
            box((.5, .02, .7), (-1.6 + i * .58, 1.58, .45), '#f07a62', None, .02)
            box((.03, .03, .16), (-1.42 + i * .58, 1.56, .62), '#f2c14e', None, .006)
        box((2.9, .4, .75), (-.45, 2.02, 2.25), '#e8604c', None, .02)
        for i in range(4):
            box((.64, .02, .64), (-1.52 + i * .71, 1.81, 2.25), '#f07a62', None, .02)
        st = group((.35, 1.86, 0))
        box((.7, .68, .96), (0, 0, .48), '#dfe6ee', st, .02)
        box((.5, .02, .34), (0, -.35, .4), '#27304a', st, .02)
        for a in (-1, 1):
            cone(.1, .1, .02, (a * .16, -.08, .975), INK, st, 10)
        pot = group((.19, 1.78, .985))
        cone(.13, .13, .16, (0, 0, .08), '#58aeb8', pot, 10)
        cone(.14, .02, .06, (0, 0, .19), '#4b8f98', pot, 10)
        window((-1.2, 2.18, 1.42), .8, .6, '#27356b' if night else '#bfe4ff')
        fr = group((1.75, 1.8, 0))
        box((.9, .1, 2.0), (0, .36, 1.0), '#cfd8e4', fr, .02)
        for q in (-1, 1):
            box((.05, .7, 2.0), (q * .43, 0, 1.0), '#cfd8e4', fr, .02)
        for z in (.03, 1.97):
            box((.9, .7, .06), (0, 0, z), '#cfd8e4', fr, .02)
        box((.8, .02, 1.88), (0, .3, 1.0), mat('#fff3cf', .8, 1.4), fr, 0)
        rnd = pick(12)
        for z in (.35, .8, 1.25, 1.65):
            box((.8, .55, .03), (0, 0, z), '#eef3f8', fr, 0)
            for i in range(4):
                h = rnd.uniform(.12, .28)
                (box if rnd.random() > .5 else lambda s, *a: cone(s[0] / 2, s[0] / 2, s[2], *a))((.13, .16, h), (-.28 + i * .19, rnd.uniform(-.1, .1), z + .015 + h / 2), rnd.choice(PAL), fr)
        hinge = group((.45, -.36, 0), fr)
        box((.9, .08, 1.98), (-.45, 0, 1.0), '#e6edf5', hinge, .03)
        box((.9, .012, .02), (-.45, -.045, 1.36), '#9aa6b8', hinge, 0)
        for z in (1.65, 1.05):
            box((.035, .05, .4), (-.8, -.06, z), '#9aa6b8', hinge, .01)
        ff = Face(group((-.42, -.045, 1.6), hinge), 0, 1.3, .13, 0, mouth_z=-.13)
        for v in [*ff.eyes.values(), *ff.mouths.values(), ff.brows, ff.shine]:
            for o in v:
                o.hide_render = True
        tb = group((-1.3, -.1, 0))
        cone(.5, .5, .05, (0, 0, .755), '#e9bd7c', tb, 18)
        cone(.05, .07, .72, (0, 0, .37), '#a86a3f', tb, 8)
        cone(.28, .1, .05, (0, 0, .03), '#a86a3f', tb, 10)

    def open(deg):
        hinge.rotation_euler.z = R(deg)
    return _set(p, stove=st, pot=pot, table=tb, fridge=SimpleNamespace(g=fr, open=open, face=ff))


def gym(name='gym', sign='NO DAYS OFF'):
    """A gym: a rack with a loaded bar on the left, dumbbells along the back, a bench on the right.
    Squat or stand in the rack: at(-1.1, .55), bar rests at z=1.42. Bench: sit at(1.2, .3).sit(.45). Talk at (0, 0).
    .bar is the loaded barbell (move it with the lifter). Rack and a friend: camera((-.6, -4.6, 1.65), (-.6, .8, 1.3), 28)."""
    with Place(name) as p:
        room('#4b4470', '#3c3f55', '#6a62a0', boards=False)
        for i in range(-3, 4):
            box((.02, 8, .005), (i * 1.2, -1.7, .001), '#2f3145', None, 0)
        box((4.6, .06, .5), (0, 2.18, 3.0), '#e8604c', None, .03)
        text(sign, .32, (0, 2.13, 3.0), CREAM)
        box((2.6, .04, 1.5), (1.0, 2.19, 1.7), mat('#a9bfd8', .12), None, .01)
        rack = group((-1.1, .85, 0))
        for q in (-1, 1):
            box((.09, .09, 2.25), (q * .62, 0, 1.12), '#e8303f', rack, .01)
            box((.09, 1.1, .08), (q * .62, .1, .05), '#e8303f', rack, .01)
            box((.09, .16, .05), (q * .62, -.1, 1.37), '#c9ccd8', rack, .005)
        box((1.33, .09, .09), (0, 0, 2.22), '#e8303f', rack, .01)
        bar = barbell(2, '#f2c14e', None, (-1.1, .72, 1.42))
        shelf_ = group((1.0, 1.85, 0))
        for z in (.42, .82):
            box((2.2, .4, .05), (0, 0, z), INK, shelf_, .01, rot=(12, 0, 0))
            for i in range(6):
                dumbbell(PAL[(i + int(z * 5)) % 7], shelf_, (-.9 + i * .36, -.03, z + .1), .82)
        for q in (-1, 1):
            box((.07, .4, .9), (q * 1.1, 0, .45), INK, shelf_, .01)
        bench = group((1.2, .35, 0))
        box((.42, 1.2, .1), (0, 0, .42), '#e8604c', bench, .04, 2)
        for b in (-1, 1):
            box((.36, .07, .38), (0, b * .42, .19), '#c9ccd8', bench, .01)
        ball(.3, (2.15, .9, .3), '#6fbf87', None, 2)
    return _set(p, rack=rack, bar=bar, bench=bench)


def candles(parent, n=16, w=1.5, h=.8, seed=4, last=None):
    """A stock chart: green and red candles on a dark screen, w by h, centered on parent. Returns each candle's group."""
    rnd, v, out = pick(seed), .45, []
    for i in range(n):
        o = v
        v = clampv(v + rnd.uniform(-.17, .18)) if last is None or i < n - len(last) else clampv(v + last[i - n + len(last)])
        up, x = v >= o, -w / 2 + w * (i + .5) / n
        c = mat('#5fe08a' if up else '#ff5a5f', .5, 1.2)
        g = group((x, 0, (min(o, v) - .5) * h), parent)
        tall = max(.025, abs(v - o) * h)
        box((w / n * .62, .012, tall), (0, 0, tall / 2), c, g, 0)
        box((w / n * .1, .01, tall + h * .11), (0, .002, tall / 2), c, g, 0)
        out.append(g)
    return out


def clampv(v):
    return max(.08, min(.92, v))


def desk(name='desk', night=True):
    """A bedroom trading desk seen from behind the monitors: he sits facing us. Sit: at(0, .95).sit(.5, pose='type').
    Desk top z=.76. .screen_glow lights his face. Show what he sees with chart(). camera((0, -3.3, 1.75), (0, .8, 1.25), 32)."""
    with Place(name) as p:
        room('#4f61a3' if night else '#8fb4d9', '#8a5f3f', '#5d6aa0' if night else CREAM)
        window((-.95, 2.18, 1.95), .8, 1.0, '#27356b' if night else '#bfe4ff', moon=night)
        frame((.85, 2.18, 2.15), .74, .42, art='#e8604c', words='BUY LOW')
        box((2.3, .85, .06), (0, 0, .73), '#a86a3f', None, .015)
        for q in (-1, 1):
            box((.08, .75, .7), (q * 1.08, 0, .35), '#6f4128', None, .01)
        for x, a in ((-.55, 16), (.55, -16)):
            m = group((x, -.16, .76), None, (0, 0, a))
            box((.62, .05, .37), (0, 0, .31), '#5d6488', m, .03)
            box((.56, .01, .31), (0, .03, .31), mat('#9fe8c0', .5, .8), m, 0)
            flat(oval(.035, .035, 8), (0, -.032, .31), '#9aa3c4', m, .01)
            box((.1, .06, .16), (0, 0, .08), '#8d8aa5', m, .01)
            box((.34, .2, .02), (0, 0, .01), '#8d8aa5', m, .005)
        box((.5, .18, .025), (0, .22, .775), CREAM, None, .008)
        mug('#e8604c', None, (.95, .15, .76))
        chair = group((0, 1.2, 0))
        box((.62, .12, .95), (0, .2, .95), '#e8303f', chair, .08, 2)
        box((.62, .6, .12), (0, -.1, .46), '#c4252f', chair, .05, 2)
        cone(.04, .04, .4, (0, 0, .22), INK, chair, 8)
        cone(.3, .06, .06, (0, 0, .05), INK, chair, 5)
        glow = lamp((0, .1, 1.15), '#b8ffd6', 6 if night else 2, .5)
        if night:
            lamp((-.8, -1.6, 2.3), '#ffcf8f', 60, .6)
    return _set(p, chair=chair, screen_glow=glow)


def chart(name='chart', words='', seed=4, last=None):
    """What's on his monitor, filling the frame: a candle chart with a face under it that can talk. .candles is each candle's group (scale z to grow it).
    camera((0, -3.2, 1.5), (0, 0, 1.5), 36): captions fit under the face."""
    with Place(name) as p:
        box((3.4, .1, 5.2), (0, .12, 1.5), INK, None, .05)
        box((1.86, .04, 3.1), (0, .04, 1.5), mat('#141c38', .6, .3), None, .02)
        for i in range(7):
            box((1.8, .004, .006), (0, .017, .9 + i * .22), '#2c3a66', None, 0)
        body = group((0, 0, 2.05))
        cs = candles(body, 12, .98, .72, seed, last)
        f = Face(group((0, 0, 1.50)), 0, 1.7, .19, .0, '#d9fff6', mouth_z=-.22)
        w = text(words, .15, (0, -.01, 2.44), '#d9fff6') if words else None
    return _set(p, body=body, candles=cs, face=f, words=w)


def street(name='street', gold=False):
    """A sidewalk with shops behind, a bus stop on the left, and a tree. People at (x, .3); a car passes in front at y=-1, size .6.
    Wide: camera((-.4, -5.0, 1.65), (-.4, 1, 1.5), 27)."""
    with Place(name) as p:
        box((16, .1, 9), (0, 9, 4), mat('#ffb37a' if gold else '#a9dcf5', .9, .45), None, 0)
        box((12, 5, .1), (0, -2.6, -.12), '#565c74', None, 0)
        for i in range(-4, 5):
            box((.7, .1, .01), (i * 1.5, -2.2, -.065), '#f2c14e', None, 0)
        box((12, 3.4, .16), (0, 1.4, -.07), '#d8cfc0', None, .02)
        for i in range(-8, 9):
            box((.015, 3.4, .004), (i * .8, 1.4, .012), '#b8ad9b', None, 0)
        for x, w, h, c, a in ((-2.9, 2.4, 4.4, '#e87f9f', '#7f78c9'), (-.55, 2.2, 3.6, '#f2c14e', '#e8604c'), (1.75, 2.3, 4.9, '#58aeb8', '#f2c14e'), (4.0, 2.1, 3.9, '#ee8a55', '#6fbf87')):
            box((w, 1.2, h), (x, 3.7, h / 2), c, None, .03)
            box((w * .78, .06, 1.2), (x, 3.08, 1.15), '#27304a', None, .02)
            for i in range(5):
                box((w * .17, .5, .05), (x - w * .36 + i * w * .18, 2.9, 1.95), a if i % 2 else CREAM, None, .01, rot=(24, 0, 0))
            for q in (-1, 1):
                box((.42, .06, .55), (x + q * w * .24, 3.08, h - .85), mat('#ffe9a8', .8, .5), None, .02)
        for x, z, s in ((-2.4, 6.0, 1), (1.4, 6.8, 1.3), (3.6, 5.8, .8)):
            for i in range(3):
                ball(.42 * s, (x + (i - 1) * .48 * s, 8.4, z - .08 * abs(i - 1)), mat('#ffffff', .9, .3), None, 1)
        stop = group((-1.8, 1.2, 0))
        cone(.03, .03, 2.3, (0, 0, 1.15), '#8d8aa5', stop, 8)
        box((.44, .05, .44), (0, -.03, 2.15), '#2f8f83', stop, .04)
        text('BUS', .15, (0, -.065, 2.15), CREAM, stop)
        box((1.3, .4, .07), (.95, .35, .46), '#a86a3f', stop, .02)
        for q in (-1, 1):
            box((.07, .34, .44), (.95 + q * .5, .35, .22), INK, stop, .01)
        cone(.09, .07, 1.5, (2.4, 1.9, .75), '#8a5233', None, 7)
        for x, y, z, r in ((2.4, 1.9, 2.0, .62), (2.05, 1.8, 1.75, .42), (2.8, 1.95, 1.8, .45)):
            ball(r, (x, y, z), '#6fbf87', None, 1)
    return _set(p, stop=stop)


def car(c='#e8604c', parent=None, loc=(0, 0, 0)):
    """A small car seen from the side, 2.6 m long, wheels on loc."""
    g = group(loc, parent)
    box((2.6, 1.2, .5), (0, 0, .5), c, g, .12, 2)
    box((1.4, 1.05, .5), (-.1, 0, .95), _shade(c, .92), g, .14, 2, .82)
    for x in (-.45, .22):
        box((.56, .02, .32), (x, -.5, .97), '#27304a', g, .03)
    for x in (-.8, .8):
        cone(.27, .27, .2, (x, -.55, .27), INK, g, 12, (90, 0, 0))
        cone(.13, .13, .22, (x, -.55, .27), '#c9ccd8', g, 10, (90, 0, 0))
    box((.05, .2, .12), (-1.31, -.35, .58), mat('#ffe9a8', .5, 1.5), g, .02)
    return g


def cafe(name='cafe', sign='BRUNCH'):
    """An outdoor table for brunch or fast food, umbrella above, a hedge and a sign behind.
    Two people: at(-.62, .55, 14).sit(.48) and at(.62, .55, -14).sit(.48); a third behind at(0, 1.35).sit(.55). Put food at (±.28, .1, .785).
    Wide: camera((0, -4.35, 1.66), (0, .5, 1.30), 31)."""
    with Place(name) as p:
        box((14, .1, 8), (0, 7, 3), mat('#a9dcf5', .9, .45), None, 0)
        box((9, 9, .1), (0, -1.8, -.05), '#e0b088', None, 0)
        box((6.4, .5, 1.0), (0, 2.4, .5), '#4f9d69', None, .12, 2)
        rnd = pick(8)
        for i in range(22):
            ball(.2, (-3 + i * .28, 2.2 + rnd.uniform(-.06, .1), 1.0 + rnd.uniform(-.05, .1)), '#6fbf87' if i % 3 else '#5aad78', None, 1)
        box((7, .3, 4), (0, 3.6, 2), '#f3d9b8', None, .02)
        box((1.9, .1, .52), (0, 3.4, 2.62), '#e8604c', None, .04)
        text(sign, .36, (0, 3.33, 2.62), CREAM)
        for a in (-1, 1):
            window((a * 2.1, 3.42, 2.5), .8, .9)
        cone(.52, .52, .05, (0, .3, .755), '#ffffff', None, 20)
        cone(.045, .06, .73, (0, .3, .38), '#c9ccd8', None, 8)
        cone(.26, .2, .05, (0, .3, .03), '#8d8aa5', None, 10)
        for i in range(8):
            a0, a1 = i * math.pi / 4, (i + 1) * math.pi / 4
            _wedge(a0, a1, 1.6, 2.92, 3.3, '#e87f9f' if i % 2 else CREAM, (0, 1.75))
        for q in (-1, 1):
            ch = group((q * .66, .75, 0))
            box((.46, .44, .05), (0, 0, .45), '#e8a04c', ch, .02)
            box((.46, .05, .5), (0, .22, .78), '#e8a04c', ch, .02)
            for a in (-1, 1):
                for b in (-1, 1):
                    box((.04, .04, .44), (a * .19, b * .18, .22), '#8d8aa5', ch, .005)
    return _set(p)


def _wedge(a0, a1, r, z0, z1, c, at):
    import bmesh
    from .world import _mesh
    bm = bmesh.new()
    v = [bm.verts.new((at[0], at[1], z1))] + [bm.verts.new((at[0] + r * math.cos(a), at[1] + r * math.sin(a), z0)) for a in (a0, a1)]
    bm.faces.new(v)
    return _mesh(bm, c, (0, 0, 0), (0, 0, 0), None, 'wedge')


def pancakes(parent=None, loc=(0, 0, 0)):
    g = group(loc, parent)
    cone(.2, .2, .015, (0, 0, .008), '#ffffff', g, 14)
    for i in range(3):
        cone(.135, .13, .035, (.006 * i, 0, .035 + i * .037), '#e0a04c' if i % 2 else '#d48f3e', g, 12)
    box((.05, .05, .025), (0, 0, .145), '#fff0a8', g, .006)
    return g


def blank(name, wall='#7f78c9', floor=None):
    """An empty colored backdrop, for a close-up of one thing or a quick joke."""
    with Place(name) as p:
        box((12, .1, 9), (0, 2.25, 2.5), wall, None, 0)
        box((12, 9, .1), (0, -2.2, -.05), floor or _shade(wall, .8), None, 0)
    return _set(p)
