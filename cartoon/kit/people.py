"""Characters: faces for anything, people with poses and moods, and the channel's regular cast."""
import math

from . import film
from .world import CREAM, INK, Place, R, ball, box, cone, curve, flat, group, mat, oval, text

# mood: eyes, mouth, eyebrow tilt (above 0 is angry, below 0 worried), eyebrow height
MOODS = {
    'flat': ('open', 'flat', 0, 0), 'happy': ('open', 'smile', -6, .1), 'joy': ('happy', 'smile', -10, .2),
    'sweet': ('happy', 'smile', -14, .15), 'smug': ('half', 'smile', 10, .05), 'mad': ('open', 'frown', 22, -.12),
    'annoyed': ('half', 'flat', 16, -.08), 'sad': ('open', 'frown', -20, .1), 'cry': ('sad', 'frown', -24, .1),
    'shock': ('wide', 'o', -12, .35), 'worried': ('open', 'wavy', -18, .15), 'tired': ('half', 'flat', 0, -.12),
    'dead': ('half', 'flat', 0, -.05), 'asleep': ('shut', 'flat', 0, 0), 'yell': ('wide', 'open', 18, .1), 'proud': ('happy', 'smile', 6, .15),
}


class Face:
    """Eyes, brows and mouth on the front (-y) of anything: a person, a clock, a sock. y is how far forward it sits."""

    made = 0

    def __init__(self, parent, y, size=1, gap=.115, z=.02, ink=INK, brows=True, mouth_z=-.13, brow_w=.062, lashes=False):
        Face.made += 1
        self.size, self.gap, self.z, self.seed = size, gap, z, Face.made * .83  # so no two blink together
        self.g = p = group((0, y, 0), parent)
        s, e, w = size, .042 * size, .062 * size
        shapes = dict(open=oval(e, e * 1.25, 10), half=oval(e * 1.15, e * 1.25, 8, 180, 360), wide=oval(e * 1.45, e * 1.7, 10),
                      shut=curve(e * 1.2, .002, .014 * s), happy=curve(e * 1.2, -.028 * s, .016 * s), sad=curve(e * 1.2, .022 * s, .016 * s))
        self.eyes = {k: [flat(pts, (q * gap, 0, z), ink, p) for q in (-1, 1)] for k, pts in shapes.items()}
        self.shine = [flat(oval(e * .3, e * .3, 6), (0, -.012, 0), mat('#ffffff', .5, .6), p, .01) for _ in (-1, 1)]
        self.lashes, self.lips = [], None
        for q in (-1, 1) if lashes else ():  # two flicks at the outer top of each eye
            for a in (28, 62):
                x, y_, dx, dz = e * math.cos(R(a)), e * 1.25 * math.sin(R(a)), math.cos(R(a - 6)), math.sin(R(a - 6))
                tip, n = .030 * s, .0055 * s
                self.lashes.append((q, flat([(q * (x - dz * n), y_ + dx * n), (q * (x + dz * n), y_ - dx * n), (q * (x + dx * tip), y_ + dz * tip)], (q * gap, .002, z), ink, p, .008)))
        b = brow_w * s
        self.brows = [flat([(-b, -.011 * s), (b, -.011 * s), (b, .011 * s), (-b, .011 * s)], (q * gap, 0, z + .1 * s), ink, p) for q in (-1, 1)] if brows else []
        m, red = mouth_z, '#5a1230'
        wave = [(-w + 2 * w * i / 8, .012 * s * math.sin(i * math.pi / 2)) for i in range(9)]
        self.mouths = dict(
            flat=[flat([(-w, -.009), (w, -.009), (w, .009), (-w, .009)], (0, 0, m), ink, p)],
            smile=[flat(curve(w, .03 * s, .018 * s), (0, 0, m - .012), ink, p)],
            frown=[flat(curve(w, -.028 * s, .018 * s), (0, 0, m), ink, p)],
            wavy=[flat([(x, z_ + .009 * s) for x, z_ in wave] + [(x, z_ - .009 * s) for x, z_ in wave[::-1]], (0, 0, m), ink, p)],
            open=[flat(oval(w * 1.05, .075 * s, 8, 180, 360), (0, 0, m + .03), red, p), flat(oval(w * .6, .03 * s, 8, 180, 360), (0, -.012, m - .008), '#ff6f7d', p, .01),
                  flat([(-w * .8, -.012), (w * .8, -.012), (w * .86, .0), (-w * .86, .0)], (0, -.013, m + .029), '#ffffff', p, .01)],
            o=[flat(oval(.026 * s, .034 * s, 8), (0, 0, m), red, p)])
        self.set()

    def set(self, eyes='open', mouth='flat', brow=0, lift=0, look=(0, 0), wide=1):
        """look is (left/right, down/up), -1 to 1. wide is how far an open mouth opens."""
        s = self.size
        for k, pair in self.eyes.items():
            for i, o in enumerate(pair):
                o.hide_render = k != eyes
                o.location.x = (-1, 1)[i] * self.gap + look[0] * .03 * s
                o.location.z = self.z + look[1] * .025 * s - (.012 * s if k == 'half' else 0)
        for i, o in enumerate(self.shine):
            o.hide_render = eyes not in ('open', 'wide')
            o.location.x = (-1, 1)[i] * self.gap - .013 * s + look[0] * .03 * s
            o.location.z = self.z + .02 * s + look[1] * .025 * s
        for q, o in self.lashes:
            o.hide_render = eyes not in ('open', 'wide', 'half')
            k = 1.4 if eyes == 'wide' else 1
            o.scale = (k, 1, .3 if eyes == 'half' else k)
            o.location.x, o.location.z = q * self.gap + look[0] * .03 * s, self.z + look[1] * .025 * s - (.018 * s if eyes == 'half' else 0)
        for i, o in enumerate(self.brows):
            o.rotation_euler.y = (1, -1)[i] * R(brow)
            o.location.z = self.z + (.1 + lift * .16) * s
        for k, parts in self.mouths.items():
            for o in parts:
                o.hide_render = k != mouth
                o.scale.z = wide if k == 'open' else 1
        if self.lips:
            self.lips.hide_render = mouth not in ('flat', 'smile')

    def feel(self, mood='flat', say=None, look=(0, 0), blink=True):
        """Set a mood. say='n2' (or a list) also moves the mouth with that line while it's being spoken."""
        eyes, mouth, brow, lift = MOODS[mood]
        t, wide = film.now(), 1
        if blink and eyes in ('open', 'half') and (t + self.seed) % 2.9 < .12:
            eyes = 'shut'
        for line in [say] if isinstance(say, str) else say or []:
            loud = film.loud(line)
            if film.speaking(line):
                mouth, wide = ('open', .4 + loud) if loud > .16 else ('flat' if mouth == 'open' else mouth, 1)
        self.set(eyes, mouth, brow, lift, look, wide)


# al/ar arms, el/er elbows, head, body. An arm is (forward, out, twist): twist above 0 brings a bent forearm across the body.
POSES = {
    'stand': dict(al=(8, 4, 0), ar=(8, 4, 0), el=12, er=12),
    'hips': dict(al=(-14, 42, 60), ar=(-14, 42, 60), el=88, er=88),
    'crossed': dict(al=(30, 44, 65), ar=(37, 44, 65), el=70, er=68),
    'shrug': dict(al=(30, 34, -46), ar=(30, 34, -46), el=96, er=96, head=(0, 0, 0)),
    'wave': dict(ar=(18, 140, 0), al=(12, 6, 0), er=18, el=14),
    'one': dict(ar=(34, 26, 8), al=(8, 4, 0), er=124, el=12, head=(-4, 0, 0)),
    'point': dict(ar=(88, 6, 0), al=(8, 4, 0), er=6, el=12),
    'point_side': dict(ar=(20, 84, 0), al=(8, 4, 0), er=6, el=12),
    'hold': dict(al=(58, -6, 0), ar=(58, -6, 0), el=42, er=42),
    'offer': dict(al=(72, 2, 0), ar=(72, 2, 0), el=14, er=14, head=(4, 0, 0)),
    'phone': dict(ar=(48, -8, 16), al=(8, 4, 0), er=86, el=12, head=(16, 0, 0)),
    'think': dict(ar=(58, -14, 20), al=(33, 44, 65), er=122, el=68, head=(-6, 0, 8)),
    'facepalm': dict(ar=(112, -4, 40), al=(8, 4, 0), er=40, el=12, head=(10, 0, 0)),
    'hands_up': dict(al=(20, 150, 0), ar=(20, 150, 0), el=20, er=20, head=(-8, 0, 0)),
    'shiver': dict(al=(42, 40, 55), ar=(48, 40, 55), el=92, er=96, head=(10, 0, 0), body=(6, 0, 0)),
    'reach': dict(al=(95, 12, 0), ar=(95, 12, 0), el=18, er=18, body=(8, 0, 0)),
    'carry': dict(al=(64, 10, 0), ar=(64, 10, 0), el=62, er=62),
    'slump': dict(al=(16, 2, 0), ar=(16, 2, 0), el=6, er=6, head=(26, 0, 0), body=(12, 0, 0)),
    'type': dict(al=(52, 2, 0), ar=(52, 2, 0), el=50, er=50, head=(6, 0, 0)),
    'eat': dict(ar=(62, -10, 16), al=(30, 4, 0), er=108, el=60),
    'whisper': dict(ar=(64, 6, 20), al=(8, 4, 0), er=128, el=12, head=(0, 0, 20), body=(0, 8, 0)),
}


class Person:
    """A character, 1.75 m tall. Place them in a shot with at(), then act()."""

    def __init__(self, skin='#8a5636', top='#f0b03a', bottom='#3f4a6b', shoe='#3a3344', sleeve='short', hair=('fade', '#231821'), build=1, size=1,
                 lips=None, lashes=False, glasses=None, beard=None, apron=None, hood=False, print=None):
        here, Place.here = Place.here, None  # people are never part of a place, so any shot can use them
        long, sk = sleeve == 'long', skin
        self.skin, self.size, self.build = skin, size, build
        self.g = group((0, -60, -20))
        self.g.scale = (size, size, size)
        self.hip = group((0, 0, .62), self.g)
        self.legs, self.knees = [], []
        for q in (-1, 1):
            h = group((q * .115, 0, 0), self.hip)
            cone(.098, .105, .29, (0, 0, -.14), bottom, h, 8)
            k = group((0, 0, -.28), h)
            ball(.096, (0, 0, 0), bottom, k, 1)
            cone(.085, .096, .28, (0, 0, -.14), bottom, k, 8)
            box((.17, .29, .11), (0, -.045, -.285), shoe, k, .035)
            self.legs.append(h)
            self.knees.append(k)
        self.torso = t = group((0, 0, -.04), self.hip)
        box((.5 * build, .32, .62), (0, 0, .31), top, t, .07, 2, .82)
        cone(.085, .08, .12, (0, 0, .65), sk, t, 8)
        if hood:
            box((.44, .2, .2), (0, .1, .62), top, t, .07, 2)
            box((.24 * build, .03, .13), (0, -.16, .17), _shade(top, .86), t, .02)
            for q in (-1, 1):
                box((.014, .014, .13), (q * .05, -.158, .48), CREAM, t, .004)
        if print:
            text(print, .1 if len(print) < 5 else .062, (0, -.165, .36), CREAM, t, (87, 0, 0), .003)
        if apron:
            box((.37, .03, .42), (0, -.158, .19), apron, t, .012)
            box((.27, .03, .2), (0, -.146, .44), apron, t, .012, rot=(-6, 0, 0))
            for q in (-1, 1):
                box((.045, .03, .2), (q * .11, -.125, .56), apron, t, .01, rot=(-14, 0, 0))
        self.arms, self.elbows, self.hands, self.fingers = [], [], [], []
        for q in (-1, 1):
            s = group((q * .245 * build, 0, .545), t)
            ball(.088, (0, 0, -.01), top, s, 2)
            cone(.062, .08, .27, (0, 0, -.14), top if long else sk, s, 8)
            if not long:
                cone(.092, .088, .17, (0, 0, -.09), top, s, 8)
            e = group((0, 0, -.27), s)
            ball(.062, (0, 0, 0), top if long else sk, e, 1)
            cone(.052, .062, .23, (0, 0, -.115), top if long else sk, e, 8)
            box((.1, .09, .12), (0, 0, -.27), sk, e, .03)
            box((.035, .05, .07), (-q * .055, -.02, -.245), sk, e, .012)
            self.arms.append(s)
            self.elbows.append(e)
            self.hands.append(group((0, 0, -.30), e))
            self.fingers.append(box((.034, .034, .13), (q * .02, -.02, -.37), sk, e, .012))
        self.head = h = group((0, 0, .70), t)
        box((.56, .5, .55), (0, 0, .27), sk, h, .13, 2, .96)
        for q in (-1, 1):
            box((.06, .1, .13), (q * .29, 0, .25), sk, h, .025)
        box((.07, .07, .09), (0, -.262, .225), sk, h, .022)
        self.face = Face(group((0, 0, .27), h), -.258, lashes=lashes)
        _hair(h, *hair)
        if lips:
            self.face.lips = flat(curve(.05, .016, .026), (0, -.255, .125), lips, h, .008)
        if glasses:
            for q in (-1, 1):
                ring = oval(.085, .075, 10)
                flat(ring + [(ring[0][0], ring[0][1] - .0001)] + [(x * .8, z * .8) for x, z in (ring + ring[:1])[::-1]], (q * .115, -.275, .29), glasses, h, .014)
            box((.06, .014, .014), (0, -.275, .3), glasses, h, .003)
        if beard:
            box((.5, .2, .17), (0, -.165, .075), beard, h, .06, 2)
            box((.2, .03, .035), (0, -.27, .175), beard, h, .01)
        Place.here = here
        self.pose()

    # ----- in a shot -----
    def at(self, x, y, turn=0, z=0):
        """Stand here, turned this many degrees (0 faces the camera, above 0 turns to their left, our right)."""
        self.g.location = (film.here().x + x, y, z)
        self.g.rotation_euler = (0, 0, R(turn))
        return self

    def pose(self, al=(0, 0, 0), ar=(0, 0, 0), el=0, er=0, head=(0, 0, 0), body=(0, 0, 0), legs=(0, 0), knees=(0, 0), down=0):
        """Every joint by hand. al/ar are (forward, out, twist); head and body are (nod, tilt, turn); down lowers the hips."""
        for i, (a, e) in enumerate(((al, el), (ar, er))):
            q = (-1, 1)[i]
            self.arms[i].rotation_euler = (R(-a[0]), R(-q * a[1]), R(-q * a[2]))
            self.elbows[i].rotation_euler = (R(-e), 0, 0)
        self.head.rotation_euler = [R(v) for v in head]
        self.torso.rotation_euler = [R(v) for v in body]
        self.hip.location.z = .62 - down
        for i in (0, 1):
            self.legs[i].rotation_euler.x = R(-legs[i])
            self.knees[i].rotation_euler.x = R(knees[i])

    def act(self, pose='stand', mood='flat', say=None, look=(0, 0), k=1, was='stand', head=(0, 0, 0), body=(0, 0, 0), legs=(0, 0), knees=(0, 0), down=0, still=False):
        """Strike a pose with a mood. k goes 0 to 1 to move into it from the pose `was`. head/body/legs add on top.
        They breathe, and nod a little while they talk, unless still=True."""
        a, b = _full(POSES[was]), _full(POSES[pose])
        p = {n: _mix(a[n], b[n], k) for n in a}
        t, s = film.now(), self.face.seed
        nod = 0 if still else math.sin(t * 2.2 + s) * .6
        turn = 0
        for line in [say] if isinstance(say, str) else say or []:
            if film.speaking(line) and not still:
                nod += film.loud(line) * 4 - 1.5
                turn += math.sin(t * 5 + s) * 3
        p['head'] = tuple(x + y for x, y in zip(p['head'], (head[0] + nod, head[1], head[2] + turn)))
        p['body'] = tuple(x + y for x, y in zip(p['body'], body))
        self.pose(**p, legs=legs, knees=knees, down=down)
        self.fingers[1].hide_render = not (pose in ('one', 'point', 'point_side') and k > .4)
        self.fingers[0].hide_render = True
        self.face.feel(mood, say, look)
        return self

    def sit(self, seat=.45, **kw):
        """act() sitting down on something `seat` meters high. Put them so their back is at the chair's back."""
        self.act(legs=(86, 86), knees=(86, 86), down=.62 - seat / self.size - .1, **kw)
        return self

    def walk(self, speed=1, stride=26, **kw):
        """act() while walking in place: move them with at() as well. Arms swing only in the 'stand' pose."""
        a = math.sin(film.now() * 9 * speed) * stride
        self.act(legs=(a, -a), knees=(max(0, -a) * .9, max(0, a) * .9), **kw)
        if kw.get('pose', 'stand') == 'stand':
            for i, v in enumerate((-a, a)):
                self.arms[i].rotation_euler.x = R(-8 - v * .9)
        self.g.location.z += abs(math.sin(film.now() * 9 * speed)) * .025
        return self

    def hop(self, height=.05, speed=7.5):
        self.g.location.z += abs(math.sin(film.now() * speed)) * height
        return self


def _full(p):
    return {**dict(al=(0, 0, 0), ar=(0, 0, 0), el=0, er=0, head=(0, 0, 0), body=(0, 0, 0)), **p}


def _mix(a, b, k):
    return tuple(x + (y - x) * k for x, y in zip(a, b)) if isinstance(a, tuple) else a + (b - a) * k


def _shade(h, k):
    return '#%02x%02x%02x' % tuple(min(255, int(int(h[i:i + 2], 16) * k)) for i in (1, 3, 5))


HAIR = ('fade', 'short', 'buns', 'bob', 'long', 'ponytail', 'curly', 'bald', 'cap', 'beanie', 'messy')


def _hair(h, style, c):
    def cap(z=.51, d=.52, y=.05, w=.62):
        box((w, d, .2), (0, y, z), c, h, .07, 2)
    if style == 'fade':
        box((.55, .48, .27), (0, .02, .64 - .12), c, h, .05, 2, 1.04)
        box((.585, .36, .2), (0, .09, .45), c, h, .03)
        for q in (-1, 1):
            box((.03, .12, .16), (q * .285, -.06, .38), c, h, .01)
    elif style == 'short':
        cap()
        box((.6, .22, .36), (0, .17, .32), c, h, .05)
        box((.44, .08, .12), (.05, -.235, .5), c, h, .03, rot=(0, -8, 0))
    elif style == 'messy':
        cap()
        box((.6, .22, .36), (0, .17, .32), c, h, .05)
        for i, (x, a) in enumerate(((-.2, 24), (-.07, 8), (.07, -10), (.2, -26))):
            cone(.075, .01, .2, (x, -.1 + .08 * (i % 2), .64), c, h, 6, (14, a * -1, 0))
    elif style == 'buns':
        cap(.49, .5, .04, .61)
        box((.6, .2, .42), (0, .18, .28), c, h, .05)
        box((.38, .06, .12), (-.09, -.245, .49), c, h, .025, rot=(0, 8, 0))
        for q in (-1, 1):
            ball(.135, (q * .24, .05, .68), c, h, 1)
    elif style in ('bob', 'long', 'ponytail'):
        cap(.51, .54, .05, .66)
        low = dict(bob=.62, long=.86, ponytail=.42)[style]
        box((.64, .24, low), (0, .2, .51 - low / 2), c, h, .07, 2)
        box((.4, .07, .13), (.08, -.24, .5), c, h, .03, rot=(0, -9, 0))
        if style == 'ponytail':
            ball(.09, (0, .34, .5), c, h, 1)
            cone(.05, .12, .5, (0, .42, .24), c, h, 7, (-12, 0, 0))
        else:
            for q in (-1, 1):
                box((.11, .36, low - .06), (q * .315, .02, .48 - (low - .06) / 2), c, h, .045, rot=(0, q * -5, 0))
    elif style == 'curly':
        for x, y, z, r in ((0, .04, .6, .27), (-.24, .04, .5, .2), (.24, .04, .5, .2), (-.14, -.12, .58, .16), (.14, -.12, .58, .16), (0, .22, .42, .26), (-.27, .1, .3, .15), (.27, .1, .3, .15)):
            ball(r, (x, y, z), c, h, 1)
    elif style == 'cap':
        cap(.53, .54, .02, .61)
        box((.4, .26, .035), (0, -.33, .47), c, h, .015)
        box((.58, .2, .16), (0, .17, .33), '#231821', h, .04)
    elif style == 'beanie':
        cap(.55, .54, .02, .62)
        box((.65, .57, .11), (0, .015, .455), _shade(c, .8), h, .03)
        ball(.075, (0, .02, .7), CREAM, h, 1)


# ---------- the regulars ----------
def guy(**kw):
    """The narrator: the channel's main character. Same face and hair in every video; change his clothes if the story needs it."""
    return Person(**{**dict(skin='#8a5636', top='#f0b03a', bottom='#3f4a6b', hair=('fade', '#231821')), **kw})


def girl(**kw):
    """His girlfriend, and the narrator when the story is hers."""
    return Person(**{**dict(skin='#b9805a', top='#e87fae', bottom='#5b6fae', shoe=CREAM, hair=('curly', '#3a2320'), lips='#d8566a', lashes=True, build=.92), **kw})


def coworker(**kw):
    return Person(**{**dict(skin='#f0c19c', top='#6fbf87', bottom='#3f4a6b', hair=('buns', '#c8502d'), build=.92, lashes=True), **kw})


def customer(**kw):
    return Person(**{**dict(skin='#f3c39b', top='#e87fae', bottom='#6d8fd0', shoe=CREAM, sleeve='long', hair=('bob', '#f2c14e'), lips='#e0605f', lashes=True, build=.95), **kw})


def buddy(**kw):
    """The friend, roommate or gym partner."""
    return Person(**{**dict(skin='#e0a878', top='#58aeb8', bottom='#4b4470', hair=('messy', '#7a4a2e'), build=1.04), **kw})


def boss(**kw):
    return Person(**{**dict(skin='#eab890', top='#dfe6ee', bottom='#4b4470', sleeve='long', hair=('bald', INK), beard='#8d8aa5', glasses=INK, build=1.08), **kw})


def mom(**kw):
    return Person(**{**dict(skin='#7d4c30', top='#7f78c9', bottom='#5a4636', sleeve='long', hair=('short', '#3b2b2b'), glasses='#e8604c', lips='#c2455a', lashes=True), **kw})


def dad(**kw):
    return Person(**{**dict(skin='#75452b', top='#6fbf87', bottom='#c9a26a', shoe='#ffffff', hair=('bald', INK), beard='#3b3438', build=1.12), **kw})


def kid(**kw):
    return Person(**{**dict(skin='#e0a878', top='#ee8a55', bottom='#4b6fae', hair=('messy', '#5a3a2a'), size=.66), **kw})
