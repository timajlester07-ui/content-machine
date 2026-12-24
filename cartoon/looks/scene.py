"""Not an episode: it pictures every set, person, pose, mood and prop, so you can see what's in the kit (looks/*.jpg).
python3 make.py looks makes the pictures again after the kit changes."""
from kit import *

LINES = [('n1', 'guy', 'Hello.', 48)]
TAIL = .2

# ---------- every set ----------
a, b = guy(), girl()
S = dict(store=store(), shopdoor=shopdoor(), bedroom=bedroom(), night=bedroom('night', night=True), closet=closet(), living=living(), living_night=living('living_night', wall='#6a62a0', night=True),
         kitchen=kitchen(), gym=gym(), desk=desk(), chart=chart(words='BUY ME'), street=street(), cafe=cafe(), blank=blank('blank', '#e87f9f'))
S['closet'].open(110)
food, taxi = pancakes(), car('#f2c14e')
extra = dict(cast=blank('cast', '#58aeb8'), poses=blank('poses', '#7f78c9'), moods=blank('moods', '#ee8a55'), props=blank('props', '#6fbf87'))
VIEW = dict(
    store=((0, -4.9, 1.9), (0, .7, 1.66), 25), shopdoor=((0, -3.4, 1.62), (0, 1.8, 1.62), 30), bedroom=((.1, -4.8, 1.7), (.1, .6, 1.25), 27), night=((.95, -4.0, 1.55), (.95, .2, 1.14), 32), closet=((0, -3.5, 1.5), (0, 1.6, 1.38), 30),
    living=((0, -4.8, 1.75), (0, .9, 1.15), 27), living_night=((-.9, -3.4, 1.7), (-1.1, 1.0, 1.35), 30), kitchen=((.3, -4.6, 1.75), (.35, .9, 1.25), 27), gym=((-.6, -4.6, 1.65), (-.6, .8, 1.3), 28),
    desk=((0, -3.3, 1.75), (0, .8, 1.25), 32), chart=((0, -3.2, 1.5), (0, 0, 1.5), 36), street=((-.4, -5.0, 1.65), (-.4, 1, 1.5), 27), cafe=((0, -4.35, 1.66), (0, .5, 1.30), 31), blank=((0, -4, 1.5), (0, .3, 1.2), 32))


def people_in(name, k):
    if name == 'store':
        a.at(-.45, .75).act('stand', 'happy')
        b.at(.55, -.75, 200).act('stand', 'happy')
        S['store'].register_face.feel('flat')
        S['store'].clock.face.feel('smug')
    elif name == 'shopdoor':
        S['shopdoor'].open(80 * ease(k * 2))
        b.at(0, 1.6).act('wave', 'joy')
    elif name in ('bedroom', 'closet', 'blank'):
        a.at(-.45, .3, 12).act('shrug', 'happy')
        b.at(.42, .3, -12).act('hips', 'annoyed')
    elif name == 'night':
        light('night')
        a.at(.56, -.3).sit(.60, pose='phone', mood='tired')
        b.at(1.34, -.3).sit(.60, pose='hold', mood='worried')
    elif name.startswith('living'):
        if name == 'living_night':
            light('night')
            a.at(-1.0, .9, -30).act('point', 'mad')
        else:
            a.at(-.42, .75).sit(.5, pose='phone', mood='happy')
            b.at(.45, .75).sit(.5, pose='crossed', mood='annoyed')
        S[name].thermostat_face.feel('worried')
    elif name == 'kitchen':
        S['kitchen'].fridge.open(100 * ease(k * 2))
        S['kitchen'].fridge.face.feel('shock')
        a.at(.75, .7, 20).act('think', 'flat')
        put(food, (-1.2, -.1, .79))
    elif name == 'gym':
        a.at(-1.1, .55).act('hands_up', 'yell')
        S['gym'].bar.location.z = 1.92
        S['gym'].bar.location.y = .55
        b.at(0, .3, -20).act('crossed', 'smug')
    elif name == 'desk':
        light('night')
        a.at(0, .95).sit(.5, pose='type', mood='shock')
    elif name == 'chart':
        S['chart'].face.feel('smug')
        for i, c in enumerate(S['chart'].candles):
            c.scale.z = pop(during(shot_at('chart') + i * .06, .3))
    elif name == 'street':
        a.at(-.6, .3).walk(mood='happy')
        put(taxi, (1.4 - 2 * k, -1.0, 0), size=.6)
    elif name == 'cafe':
        a.at(-.62, .55, 14).sit(.48, pose='eat', mood='joy')
        b.at(.62, .55, -14).sit(.48, pose='hold', mood='flat')
        put(food, (-.28, .10, .785))


def shot_at(name):
    return T[name]


T, at = {}, 0.0
for name in S:
    T[name] = at

    def f(t, k, name=name):
        camera(*VIEW[name])
        people_in(name, k)
    f.__name__ = name
    shot(S[name].place, at)(f)
    at += 1.0

# ---------- the cast ----------
CAST = [guy(), girl(), coworker(), customer(), buddy(), boss(), mom(), dad(), kid()]
for i in range(3):
    def f(t, k, i=i):
        camera((0, -5.2, 1.5), (0, .3, 1.15), 34)
        for q, p in enumerate(CAST[i * 3:i * 3 + 3]):
            p.at((q - 1) * .72, .3).act('stand', 'happy')
    f.__name__ = ('guy_girl_coworker', 'customer_buddy_boss', 'mom_dad_kid')[i]
    shot(extra['cast'].place, at)(f)
    at += 1.0

# ---------- poses and moods ----------
c = buddy()
for name in POSES:
    def f(t, k, name=name):
        camera((0, -4.2, 1.4), (0, .3, 1.1), 36)
        c.at(0, .3, 14).act(name, 'flat')
    f.__name__ = name
    shot(extra['poses'].place, at)(f)
    at += .5
for name in MOODS:
    def f(t, k, name=name):
        camera((0, -2.2, 1.6), (0, .3, 1.5), 42)
        b.at(0, .3, 8).act('stand', name)
        b.face.feel(name, blink=False)
    f.__name__ = name + '_'
    shot(extra['moods'].place, at)(f)
    at += .5

# ---------- props ----------
fr, ck = fries(), clock((0, -60, -20))
PROPS = dict(shirt=(shirt('#58aeb8', sale=True), 1), hoodie=(hoodie('#e8604c', print='MINE'), 1), hanger=(hanger(), 1.5), phone=(phone(words='hi'), 2.4), mug=(mug(), 4), fries=(fr.g, 2.6), clipboard=(clipboard(), 1.8), carton=(carton(words='STUFF'), 1.7),
             dumbbell=(dumbbell(), 2), barbell=(barbell(), .5), plant=(plant(), 1.2), clock=(ck.g, 1), car=(car(), .42), pancakes=(pancakes(), 2.2))
for name, (thing, size) in PROPS.items():
    def f(t, k, name=name, thing=thing, size=size):
        camera((0, -2.6, 1.5), (0, 0, 1.3), 40)
        put(thing, (0, 0, 1.3 - (.35 if name in ('mug', 'fries', 'carton', 'plant', 'car', 'pancakes') else 0)), (0, 0, 20 if name != 'clock' else 0), size)
        if name == 'clock':
            ck.time(8, 58)
            ck.face.feel('happy')
    f.__name__ = 'prop_' + name
    shot(extra['props'].place, at)(f)
    at += .5
