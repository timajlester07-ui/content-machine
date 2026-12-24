"""Sound effects, music and the final mix. Everything is made here from scratch, so nothing can be claimed."""
import numpy as np

SR = 44100
_r = np.random.default_rng(7)


def _t(d):
    return np.arange(int(d * SR)) / SR


def _tone(f, d, fall):
    x = _t(d)
    return np.sin(2 * np.pi * f * x) * np.exp(-x * fall)


def _noise(d, lo, hi, seed=5):
    """Air between two pitches."""
    n = int(d * SR)
    f = np.fft.rfftfreq(n, 1 / SR)
    c, w = np.sqrt(lo * hi), max(.3, np.log2(hi / lo) / 2)
    x = np.fft.irfft(np.fft.rfft(np.random.default_rng(seed).normal(0, 1, n)) * np.exp(-(np.log2(np.maximum(f, 20) / c) / w) ** 2 / .5), n)
    return x / (np.abs(x).max() + 1e-9)


def _sweep(f0, f1, d, fall=0):
    x = _t(d)
    f = f0 * (f1 / f0) ** (x / d)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-x * fall)


def _fade(x, a=.005, b=.02):
    n, m = max(1, int(a * SR)), max(1, int(b * SR))
    x = x.copy()
    x[:n] *= np.linspace(0, 1, n)
    x[-m:] *= np.linspace(1, 0, m)
    return x


def _join(*parts):
    """(when, sound, level) all on one strip."""
    n = max(int(t * SR) + len(x) for t, x, _ in parts)
    out = np.zeros(n)
    for t, x, g in parts:
        i = int(t * SR)
        out[i:i + len(x)] += x * g
    return out


def _bump(d, a=.45):
    u = np.linspace(0, 1, int(d * SR))
    return np.where(u < a, (u / a) ** 2.2, ((1 - u) / (1 - a)) ** 1.6)


def _brass(f, d):
    x = _t(d)
    v = 2 * np.pi * f * x + .12 * np.sin(2 * np.pi * 5.5 * x) * np.clip(x * 3, 0, 1)
    return _fade(sum(np.sin(k * v) / k ** 1.2 for k in range(1, 7)) / 2.2, .03, .08)


SOUNDS = {
    'ding': lambda: _join((0, _tone(1318, 1.1, 4) + .5 * _tone(2637, 1.1, 6), .32), (.24, _tone(1046, 1.3, 3.5) + .5 * _tone(2093, 1.3, 6), .32)),        # shop door bell
    'pop': lambda: _fade(_sweep(380, 950, .09, 18)) * .4,                                      # something appears or vanishes
    'whoosh': lambda: (_noise(.36, 300, 900) * np.linspace(1, 0, int(.36 * SR)) + _noise(.36, 1000, 2600, 6) * np.linspace(0, 1, int(.36 * SR))) * _bump(.36) * .17,
    'swish': lambda: _noise(.2, 1500, 5000) * _bump(.2) * .13,                                 # cloth, a hand, a page
    'thud': lambda: _join((0, _tone(92, .3, 14), .55), (0, _noise(.12, 200, 900) * np.exp(-_t(.12) * 40), .2)),
    'clatter': lambda: _join((0, _noise(.1, 800, 4000) * np.exp(-_t(.1) * 60), .22), (0, _tone(420, .18, 26), .3), (.13, _tone(380, .15, 30), .2), (.22, _tone(510, .1, 40), .12)),
    'boom': lambda: _join((0, _sweep(110, 38, .9, 4), .62), (0, _noise(.3, 60, 300) * np.exp(-_t(.3) * 12), .22)),       # the reveal
    'click': lambda: _join((0, _tone(2400, .02, 200), .16), (.0, _noise(.015, 2000, 7000), .1)),
    'tick': lambda: _tone(2100, .05, 90) * .1,
    'type': lambda: _join(*((i * .083 + (i % 3) * .012, _noise(.025, 1500, 6000, i) * np.exp(-_t(.025) * 150), .13) for i in range(9))),
    'scribble': lambda: _join(*((i * .07, _noise(.06, 2500, 7000, i) * _bump(.06), .07) for i in range(8))),
    'buzz': lambda: _join(*((i * .42, _fade(np.sign(np.sin(2 * np.pi * 155 * _t(.28))) * .5 + _noise(.28, 150, 500) * .3), .16) for i in range(2))),    # phone on a table
    'message': lambda: _join((0, _tone(1174, .16, 14), .22), (.09, _tone(1568, .3, 10), .22)),
    'alarm': lambda: _join(*((i * .16 + (i // 4) * .22, _fade(np.sign(np.sin(2 * np.pi * 1760 * _t(.09)))), .07) for i in range(8))),
    'beep': lambda: _fade(_tone(1900, .1, 2)) * .16,                                           # a scan that worked
    'wrong': lambda: _join((0, _fade(np.sign(np.sin(2 * np.pi * 180 * _t(.16)))), .1), (.2, _fade(np.sign(np.sin(2 * np.pi * 140 * _t(.3)))), .1)),    # a scan that didn't
    'cash': lambda: _join((0, _noise(.06, 2000, 7000), .13), (.07, _tone(2093, .7, 6) + .6 * _tone(2637, .7, 6) + .4 * _tone(3951, .7, 8), .16)),
    'sparkle': lambda: _join(*((i * .06, _tone(f, .5, 9), .09) for i, f in enumerate((1568, 1975, 2349, 3136, 3951)))),  # something beautiful
    'boing': lambda: _fade(np.sin(2 * np.pi * np.cumsum(190 + 130 * np.sin(2 * np.pi * 9 * _t(.6)) * np.exp(-_t(.6) * 4) + 80 * _t(.6)) / SR) * np.exp(-_t(.6) * 6)) * .3,
    'steps': lambda: _join(*((i * .17, _tone(210 - 30 * (i % 2), .07, 60), .22) for i in range(6))),                    # tiptoes
    'heartbeat': lambda: _join(*((i * .8 + j * .2, _tone(58, .22, 16), .6 - .15 * j) for i in range(3) for j in range(2))),
    'drumroll': lambda: _join(*((i * .045, _noise(.05, 300, 2500, i) * np.exp(-_t(.05) * 60), .05 + .004 * i) for i in range(26))),
    'crickets': lambda: _join(*((i * .55 + j * .05, _fade(np.sin(2 * np.pi * 4300 * _t(.035))), .05) for i in range(4) for j in range(4))),
    'trombone': lambda: _join(*((i * .34, _brass(f, .3 if i < 3 else .95), .2) for i, f in enumerate((233, 220, 207.7, 196)))),                           # wah wah
    'horn': lambda: _join(*((t, _brass(f, d), .16) for t, d in ((0, .12), (.15, .12), (.3, .5)) for f in (349, 440, 523))),                                 # victory
    'munch': lambda: _join(*((i * .17, _noise(.08, 700, 3500, i) * _bump(.08, .2), .17) for i in range(3))),
    'pour': lambda: _noise(.9, 900, 3200) * _bump(.9, .2) * .08,
    'creak': lambda: _fade(np.sign(np.sin(2 * np.pi * np.cumsum(70 + 60 * _t(.7) + 14 * np.sin(2 * np.pi * 7 * _t(.7))) / SR)) * _bump(.7)) * .045,       # an old door
    'click_heavy': lambda: _join((0, _tone(150, .1, 40), .4), (0, _noise(.04, 1000, 4000) * np.exp(-_t(.04) * 90), .25)),                                   # a switch, a lock, a rack
}


def _pluck(f, d=.35, fall=9):
    x = _t(d)
    return (np.sin(2 * np.pi * f * x) + .35 * np.sin(4 * np.pi * f * x) + .12 * np.sin(6 * np.pi * f * x)) * np.exp(-x * fall)


def _keys(f, d=1.6):
    x = _t(d)
    return _fade((np.sin(2 * np.pi * f * x) + .25 * np.sin(4 * np.pi * f * x) * np.exp(-x * 5) + .08 * np.sin(8 * np.pi * f * x) * np.exp(-x * 14)) * np.exp(-x * 2.2), .008, .1)


def _hz(n):
    return 440 * 2 ** ((n - 69) / 12)


def _loop(name):
    """(length of one round, list of (when, sound, level))"""
    if name == 'sneaky':   # tiptoe plucks: someone is up to something
        return 2.0, [(i * .25, _pluck(f), .13) for i, f in enumerate((98, 0, 123.5, 0, 146.8, 123.5, 110, 0)) if f]
    if name == 'cozy':     # warm keys: couples, home, everything's fine
        out = []
        for b, ch in enumerate(((60, 64, 67, 71), (57, 60, 64, 67), (53, 57, 60, 64), (55, 59, 62, 65))):
            out.append((b * 2.0, _keys(_hz(ch[0] - 12), 2.0), .10))
            out += [(b * 2.0 + .25 + i * .5 - (.08 if i % 2 else 0), _keys(_hz(ch[(i + 1) % 4] + (12 if i == 2 else 0))), .055) for i in range(3)]
        return 8.0, out
    if name == 'tense':    # a low pulse and a ticking clock
        out = [(i * .25, _pluck(_hz(33 if i % 16 < 12 else 34), .3, 11), .17 if i % 4 == 0 else .10) for i in range(16)]
        return 4.0, out + [(i * .5 + .25, SOUNDS['tick'](), .5) for i in range(8)] + [(0, _fade(_tone(_hz(57), 3.8, .3) + _tone(_hz(58), 3.8, .3), 1.2, 1.2), .018)]
    if name == 'sad':      # slow keys: the tragic part, played straight
        out = []
        for b, (lo, hi) in enumerate(((45, (72, 71)), (41, (69, 72)), (48, (67, 64)), (43, (71, 74)))):
            out += [(b * 2.4, _keys(_hz(lo), 2.4), .13), (b * 2.4 + .6, _keys(_hz(lo + 12)), .05), (b * 2.4 + 1.2, _keys(_hz(hi[0])), .075), (b * 2.4 + 1.8, _keys(_hz(hi[1])), .065)]
        return 9.6, out
    if name == 'hype':     # gym and montage: kick, clap, bass
        k, out = _join((0, _sweep(150, 46, .22, 14), 1)), []
        for i in range(16):
            b = i * .24
            if i % 2 == 0:
                out.append((b, k, .34))
            if i % 4 == 2:
                out.append((b, _noise(.12, 900, 4000) * np.exp(-_t(.12) * 34), .12))
            out.append((b + .12, _noise(.03, 6000, 12000) * np.exp(-_t(.03) * 90), .05))
            out.append((b + (.12 if i % 2 == 0 else 0), _pluck(_hz((33, 33, 36, 31)[i // 4]), .2, 12), .15))
        return 3.84, out
    if name == 'silly':    # oompah: showing off right before it goes wrong
        out = []
        for i, (lo, ch) in enumerate(((43, (59, 62)), (38, (59, 62)), (43, (59, 62)), (38, (60, 66)))):
            out += [(i * .5, _pluck(_hz(lo), .3, 8), .19)] + [(i * .5 + .25, _pluck(_hz(c), .18, 16), .06) for c in ch]
        return 2.0, out
    raise SystemExit(f'No music called "{name}". There is sneaky, cozy, tense, sad, hype and silly.')


def check(sounds, music):
    for s in sounds:
        if s['name'] not in SOUNDS:
            raise SystemExit(f'No sound called "{s["name"]}". There is: ' + ', '.join(SOUNDS))
    for m in music:
        _loop(m['name'])


def mix(time, voices, sounds, music, whips):
    """The whole soundtrack as one float array. voices is {line id: samples}."""
    n = int(time['end'] * SR)
    voice, fx, bed = np.zeros(n), np.zeros(n), np.zeros(n)

    def add(to, at, x, g):
        i = int(at * SR)
        if i < 0:
            x, i = x[-i:], 0
        x = x[:max(0, n - i)]
        to[i:i + len(x)] += x * g

    for c in time['cues']:
        add(voice, c['t'], voices[c['id']], .95)
    for s in sounds:
        add(fx, s['at'], SOUNDS[s['name']](), s.get('gain', 1))
    for at in whips:
        add(fx, at - .16, SOUNDS['whoosh'](), 1)
    for m in music:
        long, notes = _loop(m['name'])
        a, b = max(0, m.get('start') or 0), min(time['end'], m['end'] if m.get('end') is not None else time['end'])
        piece, k = np.zeros(max(1, int((b - a) * SR))), 0.0
        while k < b - a:
            for at, x, g in notes:
                i = int((k + at) * SR)
                if i < len(piece):
                    y = x[:len(piece) - i]
                    piece[i:i + len(y)] += y * g
            k += long
        add(bed, a, _fade(piece, .02, min(.35, (b - a) / 4)), m.get('gain', 1))
    # Music steps back while someone talks.
    talk = np.zeros(n)
    for c in time['cues']:
        talk[int(max(0, c['t'] - .1) * SR):int((c['t'] + c['d'] + .1) * SR)] = 1
    w = int(.12 * SR)
    talk = np.convolve(talk, np.ones(w) / w, 'same') if n > w else talk
    return (np.tanh((voice + fx + bed * (1 - .32 * talk)) * 1.05) * .95).astype(np.float32)
