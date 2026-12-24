"""One Hoodie. He lends her one hoodie. His closet slowly empties. Then he gets cold."""
from kit import *

TITLE = 'One Hoodie'
TAIL = 1.9
LINES = [
    # id, voice, what they say, pause before it (seconds), extras
    ('n1', 'guy', 'She was cold. So I gave her my hoodie.', .25),
    ('n2', 'guy', 'One hoodie.', .28),
    ('x1', 'girl', "I'll give it back.", .30, {'speed': .95}),
    ('n3', 'guy', 'That was October.', .55),
    ('n4', 'guy', 'Tuesday, the gray one left.', .75),
    ('n5', 'guy', 'Thursday, the blue one.', .75),
    ('n6', 'guy', 'I saw my favorite one at brunch.', .70),
    ('n7', 'guy', 'On her friend.', .30),
    ('n8', 'guy', 'I own eleven hangers now.', .75),
    ('n9', 'guy', 'Last night I was freezing.', .60),
    ('n10', 'guy', 'So I asked if I could borrow one.', .15),
    ('n11', 'guy', 'She thought about it.', .35),
    ('x2', 'girl', 'Okay. But I want it back.', 2.3, {'speed': .95}),
]

RED, GRAY, BLUE, FAV = '#e8604c', '#a9b0c2', '#3f7fd0', '#f2c14e'

# ---------- places ----------
room_day = bedroom('day', quilt='#58aeb8')
room_night = bedroom('night', quilt='#58aeb8', night=True)
his = closet('his')
hers = closet('hers', c='#fbf1da', inside='#e8b9a0', glow=True, wall='#e87f9f')
brunch = cafe('brunch')

with Place('calendar') as wall_:
    box((8, .1, 8), (0, 2.25, 2), '#4aa6a4', None, 0)
    pages = []
    for i, (m, c) in enumerate((('OCT', '#ee8a55'), ('NOV', '#7f78c9'), ('DEC', '#58aeb8'))):
        pg = group((0, 2.02 + i * .03, 2.35))
        box((1.5, .015, 1.6), (0, 0, -.8), '#ffffff', pg, 0)
        box((1.5, .02, .52), (0, -.004, -.26), c, pg, 0)
        text(m, .42, (0, -.02, -.27), CREAM, pg)
        for k in range(20):
            box((.16, .006, .12), (-.56 + (k % 5) * .28, -.012, -.70 - (k // 5) * .22), '#dfe3ec' if (i, k) != (0, 7) else RED, pg, 0)
        pages.append(pg)
    box((1.6, .12, .1), (0, 2.02, 2.38), INK, None, .02)

# ---------- cast and props ----------
him, her, her_h, pal = guy(), girl(), girl(top=RED, sleeve='long', hood=True), customer(top=FAV, hood=True, print='MINE')
for p, c in ((her_h, RED), (pal, FAV)):
    for e in p.elbows:
        cone(.078, .064, .17, (0, 0, -.27), c, e, 8)      # sleeves way past the hands
gift, loan, board = hoodie(RED), hoodie(GRAY), clipboard('HOODIE LOAN')
pen = cone(.008, .017, .26, (0, 0, 0), '#e8604c')
towel = group()                                             # the "blanket" he gets
box((.50, .34, .02), (0, .1, 0), '#ffffff', towel, .008)
box((.50, .02, .24), (0, -.08, -.115), '#ffffff', towel, .008)
for x in (-.18, .18):
    box((.05, .345, .006), (x, .1, .012), RED, towel, 0)
    box((.05, .006, .24), (x, -.092, -.115), RED, towel, 0)
cakes, cakes2, cup = pancakes(), pancakes(), mug('#e8604c')


def runaway(c):
    """A hoodie with eyes in the hood and little legs."""
    g = hoodie(c, size=.95)
    f = Face(group((0, -.062, .285), g), 0, .8, .042, 0, '#ffffff', brows=False)
    legs = []
    for q in (-1, 1):
        l = group((q * .11, 0, -.36), g)
        cone(.035, .04, .24, (0, 0, -.12), '#6b7690', l, 7)
        box((.1, .17, .07), (0, -.03, -.25), CREAM, l, .025)
        legs.append(l)
    return g, f, legs


gray, blue = runaway(GRAY), runaway(BLUE)
with his.place:
    hung = [hoodie(c, None, (x, 1.75, 1.6), .95) for x, c in ((-.62, '#7f78c9'), (.62, FAV))]
    for h in hung:
        h.rotation_euler.z = R(68)
    rail = [hanger(None, (-.8 + i * .16, 1.75, 1.95)) for i in range(11)]
    for h in rail:
        h.rotation_euler.z = R(62)
with hers.place:
    for i, c in enumerate(('#e8303f', RED, '#ee8a55', FAV, '#a7cf5a', '#6fbf87', '#58aeb8', BLUE, '#7f78c9', '#e87f9f')):
        o = hoodie(c, None, (-.81 + i * .18, 1.72, 1.58), .95)
        o.rotation_euler.z = R(64)


def tiptoe(who, start, frm, to, secs, hops):
    """Off the hanger, onto the floor, and out."""
    g, f, legs = who
    t = now() - start
    k = clamp(t / secs)
    land = drop(t / .42)
    x = lerp(frm, to, ease(clamp((t - .55) / (secs - .55))))
    walking = t > .55
    step = math.sin(t * hops)
    put(g, (x, lerp(1.70, .75, ease(t / .4)), lerp(1.62, .98, land) + (abs(step) * .07 if walking else 0)), (0, step * 5 if walking else 0, 40 if walking else lerp(68, 0, ease(t / .3))))
    for q, l in zip((-1, 1), legs):
        l.rotation_euler.x = R(38 * step * q) if walking else 0
    f.set('wide' if t < .9 else 'half', 'flat', look=(0, 0) if t < .55 else (-1, 0) if t < 1.0 else (1, 0))
    return k


# ---------- shots ----------
@shot(room_day.place, 0)
def offer(t, k):
    camera((-.10 + .05 * k, -4.2 + .4 * k, 1.60), (-.10, .4, 1.22), 31)
    cold = 1 - during(Q.n1.t + 1.5, .4)
    her.at(.42, .35, -16).act('shiver' if cold else 'stand', 'worried' if cold > .5 else 'joy', body=(wave(38, 1.4 * cold), 0, 0), look=(-.5, 0))
    give = pop(during(Q.n1.t + 1.0, .4))
    him.at(-.62, .35, 20).act('offer', 'proud', k=clamp(give), look=(.6, 0))
    between_hands(gift, him, .05, -.16 + .02 * wave(3))
    if give <= 0:
        put(gift, (0, -60, -20))


@shot(room_day.place, Q.n2.t - .10, 'glide')
def one(t, k):
    camera((-.38, -2.35 + .15 * k, 1.64), (-.50, .35, 1.46), 38)
    her.at(.42, .35, -16).act('hold', 'joy')
    him.at(-.62, .35, 8).act('one', 'smug', 'n2', k=pop(during(Q.n2.t - .05, .3)))


@shot(room_day.place, Q.x1.t - .14)
def sweet(t, k):
    camera((.02, -2.65 + .25 * k, 1.58), (0, .35, 1.36), 36)
    her_h.at(0, .35, 0).act('hold', 'sweet', 'x1', head=(0, wave(3, 5), 0), body=(0, 0, wave(3, 6)))
    her_h.elbows[0].rotation_euler.x = her_h.elbows[1].rotation_euler.x = R(-112)


@shot('calendar', Q.n3.t - .30, 'whip')
def months(t, k):
    camera((0, -1.85 + .12 * k, 1.62), (0, 2.1, 1.50), 38)
    for i in (0, 1):
        f = during(Q.n3.t + .62 + i * .28, .24)
        pages[i].rotation_euler.x = R(-150 * f * f)
        if f >= 1:
            pages[i].scale = (.001,) * 3


def his_closet(t, k, eleven=False):
    his.open(118)
    for h in rail[1:-1]:
        h.scale = (.001,) * 3


@shot(his.place, Q.n4.t - .55, 'whip')
def gray_goes(t, k):
    camera((.04 + .06 * k, -3.5 + .15 * k, 1.60), (.04, 1.2, 1.18), 30)
    his_closet(t, k)
    put(blue[0], (.22, 1.70, 1.62), (0, 0, 68))
    blue[1].set('wide' if now() > Q.n4.t + .9 else 'shut', 'flat', look=(.6, -.6))
    for l in blue[2]:
        l.scale = (.001,) * 3
    tiptoe(gray, Q.n4.t - .15, -.22, 1.9, Q.n4.d + 1.0, 17)
    him.at(-.44, .30, -4).act('stand', 'happy')                # up front with his coffee, no idea
    him.arms[1].rotation_euler.x, him.elbows[1].rotation_euler.x = R(-30), R(-78)
    hold(cup, him, 1, (0, -.07, .02), (108, 0, 0))


@shot(his.place, Q.n5.t - .50)
def blue_goes(t, k):
    camera((.06 + .04 * k, -3.35, 1.58), (.06, 1.2, 1.18), 30)
    his_closet(t, k)
    tiptoe(blue, Q.n5.t - .30, .22, 2.2, Q.n5.d + .55, 27)
    see = ease(during(Q.n5.t + .30, .25))
    him.at(-.44, .30, -4).act('stand', 'shock' if see > .5 else 'happy', look=(see, 0), head=(0, 0, 14 * see))
    him.arms[1].rotation_euler.x, him.elbows[1].rotation_euler.x = R(-30), R(-78)
    hold(cup, him, 1, (0, -.07, .02), (108, 0, 0))


@shot('brunch', Q.n6.t - .40, 'whip')
def table(t, k):
    camera((-.40 + .03 * k, -3.55 + .2 * k, 1.62), (-.38, .5, 1.30), 32)
    put(cakes, (-.28, .10, .785))
    put(cakes2, (.27, .12, .785))
    see = ease(during(Q.n6.t + .75, .3))
    him.at(-.62, .55, -10 + 30 * see).sit(.48, pose='eat', mood='joy' if see < .5 else 'shock', k=1 - .75 * see, look=(see, 0))
    her.at(-.02, 1.35, 0).sit(.55, pose='hold', mood='sweet', look=(.6, 0))
    pal.at(.66, .55, -14).sit(.48, pose='hold', mood='happy', look=(-.6, 0))


@shot('brunch', Q.n7.t - .12, 'glide', captions=1450)
def friend(t, k):
    camera((.50, -2.0 + .25 * ease(k), 1.44), (.63, .55, 1.13), 37)
    put(cakes, (-.28, .10, .785))
    put(cakes2, (.27, .12, .785))
    him.at(-.62, .55, 26).sit(.48, pose='slump', mood='shock')
    her.at(-.02, 1.35, 10).sit(.55, pose='hold', mood='sweet', look=(.8, 0))
    hi = pop(during(Q.n7.t + .25, .3))
    pal.at(.66, .55, -8).sit(.48, pose='wave', was='hold', k=hi, mood='sweet', body=(-4, 0, 0))
    pal.arms[1].rotation_euler.y += R(wave(15, 16)) * hi


@shot(his.place, Q.n8.t - .30, 'whip')
def hangers(t, k):
    camera((0, -3.2 + .35 * k, 1.42), (0, 1.6, 1.22), 31)
    his.open(118)
    for h in hung:
        h.scale = (.001,) * 3
    for i, h in enumerate(rail):
        h.rotation_euler.y = R(math.sin(now() * 5 + i * .55) * 13 * math.exp(-t * .7))
    fall = during(Q.n8.end + .02, .45)
    rail[7].location.z -= 1.75 * fall ** 2
    rail[7].rotation_euler.y += R(70 * fall)
    him.at(0, 1.05, 0).act('slump', 'dead', head=(-22, 0, 0), legs=(116, 112), knees=(104, 100), down=.40)




@shot(room_night.place, Q.n9.t - .22)
def freezing(t, k):
    light('night')
    camera((.94 - .04 * k, -4.0 + .3 * k, 1.55), (.94, .2, 1.14), 32)
    him.at(.56, -.30, 6).sit(.60, pose='shiver', mood='worried', body=(wave(42, 1.6), 0, wave(38, 1.4)), look=(0, 0))
    put(towel, (.56, -.62, .80), (6, 0, 6))
    her_h.at(1.30, -.30, -6).sit(.60, pose='hold', mood='sweet', body=(0, wave(2.4, 3), 0))


@shot(room_night.place, Q.n10.t - .06, 'glide')
def ask(t, k):
    light('night')
    camera((.90, -3.45 + .2 * k, 1.55), (.95, .1, 1.24), 34)
    up = ease(during(Q.n10.t + .35, .4))
    him.at(.56, -.30, 6 + 30 * up).sit(.60, pose='hold', was='shiver', k=up, mood='worried', body=(wave(42, 1.2), 0, 0), head=(0, 6 * up, 0), look=(.9 * up, 0))
    put(towel, (.56, -.62, .80), (6, 0, 6))
    her_h.at(1.30, -.30, -6 - 22 * up).sit(.60, pose='hold', mood='flat' if up > .4 else 'sweet', look=(-.9 * up, 0))


@shot(room_night.place, Q.n11.t - .10, 'glide')
def think(t, k):
    light('night')
    camera((1.16, -2.55 + .3 * k, 1.58), (1.26, -.2, 1.40), 38)
    him.at(.56, -.30, 36).sit(.60, pose='hold', mood='worried', body=(wave(42, 1.2), 0, 0), look=(.9, 0))
    put(towel, (.56, -.62, .80), (6, 0, 6))
    up = ease(during(Q.n11.t, .35))
    her_h.at(1.30, -.30, -6).sit(.60, pose='think', was='hold', k=up, mood='flat', look=(.7 if t % 1.5 < .75 else -.5, .9))


@shot(hers.place, Q.x2.t - 1.85, 'whip', captions=1450)
def vault(t, k):
    camera((0, -3.7 + .55 * ease(k), 1.52), (0, 1.6, 1.42), 31)
    hers.open(118 * ease(during(Q.x2.t - 1.65, .7)))


@shot(room_night.place, Q.x2.t - .16, 'whip')
def terms(t, k):
    light('night')
    camera((.04, -3.85 + .2 * k, 1.58), (.02, .3, 1.24), 33)
    her_h.at(.40, .30, -18).act('offer', 'sweet', 'x2', look=(-.7, 0), head=(0, wave(3, 3), 0))
    put(board, (.03, -.30, 1.20 + wave(3, .006)), (8, 0, -8), 1.15)
    put(loan, (.52, -.28, .84 + wave(3, .008)), (0, wave(2.5, 3), 4), .72)
    him.at(-.56, .30, 24).act('stand', 'dead', body=(wave(40, .8), 0, 0), look=(.8, 0))


@shot(room_night.place, Q.x2.end + .12)
def signs(t, k):
    light('night')
    camera((-.50, -2.55 + .3 * k, 1.60), (-.52, .3, 1.34), 37)
    him.at(-.52, .30, 0).act('hold', 'dead', body=(wave(40, .6), 0, 0), still=True)
    writing = 1 - during(Q.x2.end + 1.1, .1)
    him.arms[0].rotation_euler.x += R(4 * math.sin(now() * 31)) * writing
    him.arms[0].rotation_euler.z += R(20 + 5 * math.sin(now() * 23) * writing)
    put(board, (-.50, -.13, 1.02), (-24, 0, 0), 1.05)
    hold(pen, him, 0, (.02, -.06, -.02), (30, 0, 0))


# ---------- sound ----------
music('cozy', 0, Q.x1.end + .1)
music('sneaky', Q.n4.t - .5, Q.n6.t - .45)
music('cozy', Q.n6.t - .3, Q.n7.t - .1)
music('sad', Q.n8.t - .2, Q.n11.t - .1, .9)
sfx('swish', Q.n1.t + 1.0)
sfx('pop', Q.n2.t)
sfx('swish', Q.n3.t + .66)
sfx('swish', Q.n3.t + .92)
sfx('thud', Q.n4.t + .02, .6)
sfx('steps', Q.n4.t + .40)
sfx('steps', Q.n4.t + 1.40, .8)
sfx('thud', Q.n5.t - .12, .6)
sfx('steps', Q.n5.t + .25)
sfx('steps', Q.n5.t + .95, .7)
sfx('munch', Q.n6.t + .05)
sfx('boom', Q.n7.t + .10)
sfx('creak', Q.n8.t - .1, .7)
sfx('clatter', Q.n8.end + .40)
for i in range(5):
    sfx('tick', Q.n11.t + .1 + i * .42)
sfx('creak', Q.x2.t - 1.65, .6)
sfx('sparkle', Q.x2.t - 1.25)
sfx('scribble', Q.x2.end + .30)
sfx('scribble', Q.x2.end + .72, .8)
