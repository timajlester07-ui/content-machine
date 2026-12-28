#!/usr/bin/env python3
"""Turns a scene file into a finished cartoon. See GUIDE.md.

  python3 make.py next                        what Jarvis wants made next
  python3 make.py take                        take that job: makes .work/<id>/ (with the old scene.py if it's a fix)
  python3 make.py voices <scene.py>           read the lines out loud; prints when each one starts
  python3 make.py sheet  <scene.py> [what]    small test pictures on one sheet: every shot, or some (offer,brunch),
                                              or 12 pictures of one shot's motion (offer, or seconds: 3.0-4.5)
  python3 make.py film   <scene.py>           start the real render in the background (an hour or so)
  python3 make.py wait   <scene.py>           wait up to 9 minutes for it and say how far it is; run it again until it's done
  python3 make.py redo   <scene.py> 3.0-4.5   throw away those seconds of finished frames, so film makes them again
  python3 make.py finish <scene.py>           sound, captions, checks: writes video.mp4 and proof.json
  python3 make.py send   <scene.py>           hand it to Jarvis, with the scene file
  python3 make.py looks                       new pictures of everything in the kit (after changing the kit)
  python3 make.py fail   <scene.py> "why"     give the job back

For the weekly episode (the job says "wide" or "join"; see GUIDE.md):
  python3 make.py join   <folder>             puts the filmed sketches together into video.mp4, with proof.json
  python3 make.py send   <folder>             hands the episode in
  python3 make.py reopen <folder> <ids>       for a fix he asked for: film these sketches again (ids, comma-separated)

Jarvis's address comes from JARVIS_URL. JARVIS_TOKEN is only needed where the network doesn't add the key itself.
"""
import ast
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent
WORK = ROOT / '.work'
PY = ROOT / '.v' / 'bin' / 'python'
FPS = 30
MB = 1024 * 1024


def stop(why, code=1):
    print(why, file=sys.stderr)
    raise SystemExit(code)


# ---------- talking to Jarvis ----------
def ask(method, path, data=None, file=None, kind='application/json', keep=None):
    base = os.environ.get('JARVIS_URL', '').rstrip('/')
    if not base:
        stop('Set JARVIS_URL to the address of Jarvis first.')
    cmd = ['curl', '-sS', '--max-time', '600', '-X', method, '-w', '\n%{http_code}', base + path]
    if os.environ.get('JARVIS_TOKEN'):
        cmd += ['-H', 'Authorization: Bearer ' + os.environ['JARVIS_TOKEN']]
    if data is not None:
        cmd += ['-H', f'Content-Type: {kind}', '--data-binary', '@-']
    if file:
        cmd += ['-H', f'Content-Type: {kind}', '--data-binary', f'@{file}']
    r = subprocess.run(cmd, input=None if data is None else json.dumps(data).encode(), capture_output=True)
    body, _, code = r.stdout.decode('utf-8', 'replace').rpartition('\n')
    if r.returncode:
        return 0, r.stderr.decode('utf-8', 'replace').strip()
    if keep:
        return int(code), body
    try:
        return int(code), json.loads(body)
    except ValueError:
        return int(code), body[:300]


def job_of(folder):
    f = folder / 'job.json'
    return json.loads(f.read_text()) if f.exists() else None


def report(folder, step, pct):
    """Tell the Producer or Editor desk how far along it is. False means Jarvis gave the job to someone else."""
    j = job_of(folder)
    if not j or not os.environ.get('JARVIS_URL'):
        return True
    code, r = ask('POST', '/api/tube/make', dict(op='stage', id=j['id'], take=j['take'], step=step, pct=pct))
    return code != 400


def wide(folder):
    """Is this one widescreen: a sketch of the weekly episode, or the episode itself?"""
    return bool((job_of(folder) or {}).get('wide'))


def shape(folder, size):
    """(width, height) turned to suit the video: given tall, returned wide for the episode."""
    w, h = size
    return (h, w) if wide(folder) else (w, h)


# ---------- the scene file ----------
def read_scene(path):
    """LINES and TAIL out of the scene file without running it."""
    got = {}
    for n in ast.parse(Path(path).read_text(encoding='utf-8')).body:
        if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name) and n.targets[0].id in ('LINES', 'TAIL', 'TITLE'):
            try:
                got[n.targets[0].id] = ast.literal_eval(n.value)
            except ValueError:
                stop(f'{n.targets[0].id} has to be written out plainly (no math or variables in it).')
    if 'LINES' not in got:
        stop('The scene file needs LINES.')
    return got['LINES'], float(got.get('TAIL', 1.4))


def timing(path):
    """time.json, as long as it still matches the scene's LINES."""
    f = path.parent / 'time.json'
    if not f.exists():
        stop('Run voices first.')
    t = json.loads(f.read_text())
    if [(c['id'], c['who'], c['text']) for c in t['cues']] != [(l[0], l[1], l[2].strip()) for l in read_scene(path)[0]]:
        stop('LINES changed since the voices were made. Run voices again.')
    return t


def load(path):
    """Run the scene file: builds the world and the shots, and writes plan.json (what the captions and sound need)."""
    sys.path.insert(0, str(ROOT))
    folder = path.parent
    t = timing(path)
    from kit import film, sound
    film.load_time(str(folder / 'time.json'))
    film.set_wide(wide(folder))
    exec(compile(path.read_text(encoding='utf-8'), str(path), 'exec'), {'__name__': 'scene', '__file__': str(path)})
    whole, moving = film.ready()
    sound.check(film.SOUNDS, film.MUSIC)
    w, h = shape(folder, (1080, 1920))
    # A shot says how far down its words sit out of 1920; on a wide picture that lands lower in proportion.
    low = lambda y: min(1000, round(y * .69)) if wide(folder) else y
    plan = dict(fps=FPS, w=w, h=h, frames=int(t['end'] * FPS), end=t['end'], cues=[{k: c[k] for k in ('id', 'who', 'text', 't', 'd')} for c in t['cues']],
                shots=[dict(name=s.name, at=s.at, end=s.end, how=s.how, captions=low(s.captions)) for s in film.SHOTS], sounds=film.SOUNDS, music=film.MUSIC)
    (folder / 'plan.json').write_text(json.dumps(plan))
    print(f'{t["end"]:.1f} seconds, {len(plan["shots"])} shots, {whole} pieces ({moving} of them move)', flush=True)
    return film, plan


def finger(path):
    h = hashlib.sha256()
    for f in [path, path.parent / 'time.json', *sorted((ROOT / 'kit').glob('*.py'))]:
        h.update(f.read_bytes())
    return h.hexdigest()


def spans(what, plan):
    m = re.fullmatch(r'(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)', what or '')
    if m:
        return float(m[1]), min(plan['end'], float(m[2]))
    s = next((s for s in plan['shots'] if s['name'] == what), None)
    if not s:
        stop(f'"{what}" isn’t a stretch like 3.0-4.5 or one of the shots: ' + ', '.join(s['name'] for s in plan['shots']))
    return s['at'], s['end']


def node(*args):
    env = dict(os.environ)
    if not env.get('NODE_PATH'):
        env['NODE_PATH'] = subprocess.run(['npm', 'root', '-g'], capture_output=True, text=True).stdout.strip()
    subprocess.run(['node', str(ROOT / 'kit' / 'captions.cjs'), *map(str, args)], check=True, env=env)


# ---------- the steps ----------
def do_next():
    code, r = ask('GET', '/api/tube/next')
    if code != 200:
        stop(f'Jarvis answered {code}: {r}')
    print(json.dumps(r, indent=1, ensure_ascii=False))


def do_take():
    code, r = ask('GET', '/api/tube/next')
    if code != 200:
        stop(f'Jarvis answered {code}: {r}')
    if not r.get('job'):
        print('NOTHING TO DO:', r.get('why'))
        raise SystemExit(3)
    j = r['job']
    code, got = ask('POST', '/api/tube/make', dict(op='take', id=j['id']))
    if code != 200:
        stop(f'Could not take it: {got}')
    folder = WORK / j['id']
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'job.json').write_text(json.dumps({**j, 'take': got['take'], 'taste': r.get('taste', [])}, ensure_ascii=False, indent=1))
    if j.get('work'):
        code, old = ask('GET', f'/api/tube/work/{j["id"]}', keep=True)
        if code == 200 and not (folder / 'scene.py').exists():
            (folder / 'scene.py').write_text(old, encoding='utf-8')
    print(json.dumps({**j, 'taste': r.get('taste', [])}, indent=1, ensure_ascii=False))
    if j.get('kind') == 'join':
        print(f'\nIt’s yours: the whole episode. Folder {folder}. No scene to write: run make.py join, then make.py send.'
              + (' He asked for a change first: see "fix", and use make.py reopen.' if j.get('fix') else ''))
        return
    print(f'\nIt’s yours. Work in {folder}' + ('; the last cut’s scene.py is already there.' if (folder / 'scene.py').exists() else '; write scene.py there.'))


def do_voices(path):
    from kit import voices
    lines, tail = read_scene(path)
    t = voices.record(lines, tail, path.parent)
    for c in t['cues']:
        print(f'{c["t"]:6.2f} to {c["t"] + c["d"]:6.2f}  {c["id"]:4} {c["who"]:4} {c["text"]}')
    print(f'{t["end"]:6.2f}  end: {int(t["end"] * FPS)} frames, about {t["end"] * FPS * 4.4 / 60:.0f} minutes to film')
    if t['end'] > 60:
        print('NOTE: over a minute. Shorter is funnier, and it films faster.')
    report(path.parent, 'making', 3)


def do_sheet(path, what=None):
    film, plan = load(path)
    folder = path.parent
    small = folder / 'small'
    small.mkdir(exist_ok=True)
    if what and ',' in what:
        times = [a + (b - a) * k for a, b in (spans(x.strip(), plan) for x in what.split(',')) for k in (.12, .5, .92)]
    elif what:
        a, b = spans(what, plan)
        n = 12
        times = [(a + (b - a) * (i + .5) / n) for i in range(n)]
    else:
        times = [s['at'] + (s['end'] - s['at']) * k for s in plan['shots'] for k in ((.12, .5, .92) if s['end'] - s['at'] > .8 else (.5,))]
    name = lambda t: next(s['name'] for s in reversed(plan['shots']) if t >= s['at'] - 1e-9)
    out = []
    (folder / 'times.json').write_text(json.dumps(times))
    helpers = [subprocess.Popen([sys.executable, str(ROOT / 'make.py'), '_small', str(path), str(n)], stdout=subprocess.DEVNULL) for n in (1, 2)] if len(times) > 4 else []
    _small(path, 0, film, len(helpers) + 1)
    if any(h.wait() for h in helpers):
        stop('A test picture failed.')
    for i, t in enumerate(times):
        out.append(dict(url=f'/small/{i:03}.png', t=t, name=name(t)))
    pages = []
    for p in range(0, len(out), 18):
        (folder / 'sheet.json').write_text(json.dumps(out[p:p + 18]))
        pages.append(folder / f'sheet{p // 18 + 1}.jpg')
        node('sheet', folder, pages[-1], 6)
    print('Look at:', *pages)
    report(folder, 'making', 5)


def do_looks():
    """Pictures of everything in the kit, for the guide."""
    path, folder = WORK / 'looks' / 'scene.py', WORK / 'looks'
    folder.mkdir(parents=True, exist_ok=True)
    path.write_text((ROOT / 'looks' / 'scene.py').read_text())
    do_voices(path)
    film, plan = load(path)
    (folder / 'plan.json').write_text(json.dumps({**plan, 'cues': []}))
    (folder / 'small').mkdir(exist_ok=True)
    (folder / 'times.json').write_text(json.dumps([(s['at'] + s['end']) / 2 for s in plan['shots']]))
    helpers = [subprocess.Popen([sys.executable, str(ROOT / 'make.py'), '_small', str(path), str(n)], stdout=subprocess.DEVNULL) for n in (1, 2)]
    _small(path, 0, film)
    if any(h.wait() for h in helpers):
        stop('A picture failed.')
    (folder / 'plan.json').write_text(json.dumps({**plan, 'cues': []}))
    pics = [dict(url=f'/small/{i:03}.png', t=s['at'], name=s['name']) for i, s in enumerate(plan['shots'])]
    names = [p['name'] for p in pics]
    cast, poses, moods, props = names.index('guy_girl_coworker'), names.index('stand'), names.index('flat_'), names.index('prop_shirt')
    for name, part in dict(sets=pics[:cast], cast=pics[cast:poses], poses=pics[poses:moods], moods=pics[moods:props], props=pics[props:]).items():
        (folder / 'sheet.json').write_text(json.dumps([{**p, 'name': re.sub('^prop_|_$', '', p['name'])} for p in part]))
        node('sheet', folder, ROOT / 'looks' / f'{name}.jpg', min(7, len(part)))
    print('Look at looks/sets.jpg, cast.jpg, poses.jpg, moods.jpg and props.jpg')


def _small(path, part, film=None, of=3):
    if film is None:
        film, _ = load(path)
    for i, t in enumerate(json.loads((path.parent / 'times.json').read_text())):
        if i % int(of) == int(part):
            film.render(t, path.parent / 'small' / f'{i:03}.png', *shape(path.parent, (270, 480)), 4)


def do_film(path):
    folder = path.parent
    if running(folder):
        stop('It’s already filming. Use wait.')
    timing(path)
    log = open(folder / 'film.log', 'ab')
    p = subprocess.Popen([sys.executable, '-u', str(ROOT / 'make.py'), '_film', str(path)], stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True)
    (folder / 'film.pid').write_text(str(p.pid))
    print('Filming in the background. Run wait until it says it’s done.')


def _film(path):
    folder, frames = path.parent, path.parent / 'frames'
    film, plan = load(path)
    key = finger(path)
    note = folder / 'frames.key'
    if frames.exists() and (not note.exists() or note.read_text() != key):
        for f in frames.glob('*.png'):
            f.unlink()
        print('The scene changed, so earlier frames were cleared.', flush=True)
    frames.mkdir(exist_ok=True)
    note.write_text(key)
    todo = [i for i in range(plan['frames']) if not (frames / f'{i:04}.png').exists()]
    *tall, samples = [int(x) for x in os.environ.get('CARTOON_SIZE', '540x960x6').split('x')]  # smaller only for trying the kit out
    size = (*shape(folder, tall), samples)
    began = beat = time.time()
    for n, i in enumerate(todo, 1):
        tmp = folder / 'now.png'
        film.render(i / FPS, tmp, *size)
        tmp.rename(frames / f'{i:04}.png')
        have = plan['frames'] - len(todo) + n
        if n % 10 == 0 or n == len(todo):
            print(f'F {have}/{plan["frames"]} {(time.time() - began) / n:.1f} s each', flush=True)
        if time.time() - beat > 240:
            beat = time.time()
            if not report(folder, 'making', 5 + 83 * have / plan['frames']):
                stop('Jarvis took this job back, so filming stopped.', 4)
    print('DONE', flush=True)


def running(folder):
    try:
        pid = int((folder / 'film.pid').read_text())
        return '_film' in Path(f'/proc/{pid}/cmdline').read_text()
    except (OSError, ValueError):
        return False


def do_wait(path, longest=540):
    folder, end = path.parent, time.time() + float(longest)
    while running(folder) and time.time() < end:
        time.sleep(3)
    have = len(list((folder / 'frames').glob('*.png')))
    want = json.loads((folder / 'plan.json').read_text())['frames']
    if running(folder):
        lines = [l for l in (folder / 'film.log').read_text(errors='replace').splitlines() if l.startswith('F ')]
        each = float(lines[-1].split()[2]) if lines else 5
        print(f'STILL FILMING: {have} of {want} frames, about {(want - have) * each / 60:.0f} minutes left. Run wait again.')
    elif have >= want:
        print(f'DONE: all {want} frames.')
    else:
        print((folder / 'film.log').read_text(errors='replace')[-1500:])
        stop(f'It stopped at {have} of {want}. Fix what went wrong, then run film again: it carries on from there.')


def do_redo(path, what):
    folder = path.parent
    a, b = spans(what, json.loads((folder / 'plan.json').read_text()))
    n = 0
    for i in range(int(a * FPS), int(b * FPS) + 1):
        f = folder / 'frames' / f'{i:04}.png'
        if f.exists():
            f.unlink()
            n += 1
    (folder / 'frames.key').write_text(finger(path))
    print(f'{n} frames cleared. Everything else is kept, so only use this when nothing outside {what} changed. Run film.')


def do_finish(path):
    from kit import sound, voices
    folder = path.parent
    plan = json.loads((folder / 'plan.json').read_text())
    have = len(list((folder / 'frames').glob('*.png')))
    if have < plan['frames']:
        stop(f'Only {have} of {plan["frames"]} frames are filmed.')
    report(folder, 'editing', 90)
    lines = {c['id']: voices.read_wav(folder / f'{c["id"]}.wav') for c in plan['cues']}
    voices.save_wav(folder / 'mix.wav', sound.mix(plan, lines, plan['sounds'], plan['music'], [s['at'] for s in plan['shots'] if s['how'] == 'whip']))
    node('frames', folder)
    report(folder, 'editing', 96)
    level_out(folder / 'mix.wav', folder / 'loud.m4a')
    # A sketch is joined into a video of several minutes, so it's squeezed harder to keep the episode a size Jarvis takes.
    crf, rate, buf = ('21', '3500k', '7M') if wide(folder) else ('20', '9M', '18M')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-framerate', str(FPS), '-i', str(folder / 'done' / '%04d.jpg'), '-i', str(folder / 'loud.m4a'), '-c:v', 'libx264', '-preset', 'slow', '-crf', crf, '-maxrate', rate, '-bufsize', buf, '-pix_fmt', 'yuv420p',
                    '-c:a', 'copy', '-shortest', '-movflags', '+faststart', str(folder / 'video.mp4')], check=True)
    proof = checks(folder, plan)
    (folder / 'proof.json').write_text(json.dumps(proof, ensure_ascii=False))
    for p in proof:
        print('OK  ' if p['ok'] else 'BAD ', p['name'], '|', p['note'])
    print(folder / 'video.mp4')
    if not all(p['ok'] for p in proof):
        stop('Something needs fixing before it’s sent.')


def measure(file):
    """(loudness in LUFS, highest peak in dB)"""
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', str(file), '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    s = r[r.rindex('Summary:'):]
    return float(re.search(r'I:\s+(-?[\d.]+|-inf)', s)[1]), float(re.search(r'Peak:\s+(-?[\d.]+|-inf)', s)[1])


def level_out(src, dst):
    """Brings the sound to YouTube's level, squeezed the way the video carries it, without clipping. The limiter eats some
    loudness and the squeezing adds some peak, so this measures what came out and nudges both."""
    gain, top = -14 - measure(src)[0], -2.0
    for _ in range(5):
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(src), '-af', f'volume={max(-12, min(16, gain)):.2f}dB,aresample=192000,alimiter=limit={10 ** (top / 20):.3f}:attack=2:release=60:level=false',
                        '-ar', '48000', '-c:a', 'aac', '-b:a', '160k', str(dst)], check=True)
        level, peak = measure(dst)
        off, over = -14 - level, peak + .8
        if abs(off) < .5 and over <= 0:
            break
        gain, top = gain + off, max(-8.0, top - max(0, over))


def checks(folder, plan):
    """What the Editor desk shows: each check with what it found."""
    out, v = [], folder / 'video.mp4'
    say = lambda name, ok, note: out.append(dict(name=name, ok=bool(ok), note=note))
    i = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,width,height,r_frame_rate,nb_frames:format=duration,size', '-of', 'json', str(v)], capture_output=True, text=True, check=True).stdout)
    pic = next(s for s in i['streams'] if s['codec_type'] == 'video')
    secs, size = float(i['format']['duration']), int(i['format']['size']) / MB
    say('Length', 8 <= secs <= 180 and abs(secs - plan['end']) < .3, f'{secs:.1f} seconds')
    say('Picture', (pic['width'], pic['height'], pic['r_frame_rate']) == (*shape(folder, (1080, 1920)), '30/1'), f'{pic["width"]} by {pic["height"]}, {pic["r_frame_rate"].split("/")[0]} frames a second')
    say('File size', size < 58, f'{size:.0f} MB')
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', str(v), '-vf', 'blackdetect=d=0.05:pix_th=0.06,freezedetect=n=-62dB:d=1.6', '-an', '-f', 'null', '-'], capture_output=True, text=True).stderr
    black = re.findall(r'black_start:([\d.]+)', r)
    frozen = re.findall(r'freeze_start: ([\d.]+)', r)
    say('No black or stuck frames', not black and not frozen, 'none' if not black and not frozen else '; '.join([f'black at {x}s' for x in black] + [f'stuck at {x}s' for x in frozen]))
    level, peak = measure(v)
    say('Loudness', -16 <= level <= -12.5 and peak <= -.3, f'{level:.1f} LUFS (YouTube plays at -14), peak {peak:.1f} dB')
    say('Voices', *heard(folder, plan))
    late = [c['id'] for c in plan['cues'] if c['t'] + c['d'] > plan['end']]
    say('Captions', not late, f'{len(plan["cues"])} lines, word by word')
    return out


def heard(folder, plan):
    """Is every line loud enough to follow? With a Whisper model folder in LISTEN, it also checks the words can be made out."""
    import numpy as np
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(folder / 'video.mp4'), '-ar', '16000', '-ac', '1', '-f', 'f32le', '-'], capture_output=True).stdout
    a = np.frombuffer(raw, np.float32)
    if os.path.isdir(os.environ.get('LISTEN', '')):
        from faster_whisper import WhisperModel
        got = ' '.join(s.text for s in WhisperModel(os.environ['LISTEN'], device='cpu', compute_type='int8', cpu_threads=4).transcribe(a)[0])
        w = lambda s: re.findall(r'[a-z0-9]+', s.lower().replace("'", '').replace('’', ''))
        want, have = [x for c in plan['cues'] for x in w(c['text'])], set(w(got))
        miss = [x for x in want if x not in have and not x.isdigit()]
        k = 1 - len(miss) / len(want)
        return k > .8, f'a listening check heard {k:.0%} of the words' + (f' (not: {", ".join(miss[:6])})' if miss else '')
    quiet = []
    for c in plan['cues']:
        x = a[int(c['t'] * 16000):int((c['t'] + c['d']) * 16000)]
        if not len(x) or 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9) < -27:
            quiet.append(c['id'])
    return not quiet, f'all {len(plan["cues"])} lines come through clearly' if not quiet else 'too quiet: ' + ', '.join(quiet)


def do_join(path):
    """The episode: its sketches' finished videos, end to end. They were all made the same way, so nothing is re-encoded."""
    folder, j = path.parent, job_of(path.parent)
    if not j or j.get('kind') != 'join':
        stop('This folder isn’t an episode to join.')
    base, names = os.environ['JARVIS_URL'].rstrip('/'), []
    for n, part in enumerate(j['parts'], 1):
        file = folder / f'part{n}.mp4'
        cmd = ['curl', '-sSf', '--retry', '3', '--max-time', '600', '-o', str(file), f'{base}/api/tube/video/{part["id"]}']
        if os.environ.get('JARVIS_TOKEN'):
            cmd += ['-H', 'Authorization: Bearer ' + os.environ['JARVIS_TOKEN']]
        if subprocess.run(cmd).returncode:
            stop(f'Could not fetch the sketch “{part["title"]}”.')
        names.append(file.name)
        print(f'{n}/{len(j["parts"])} {part["title"]}', flush=True)
    (folder / 'parts.txt').write_text(''.join(f"file '{x}'\n" for x in names))
    report(folder, 'editing', 50)
    v = folder / 'video.mp4'
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-i', str(folder / 'parts.txt'), '-c', 'copy', '-movflags', '+faststart', str(v)], check=True)
    report(folder, 'editing', 80)
    seconds = lambda f: float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(f)], capture_output=True, text=True, check=True).stdout)
    pic = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', str(v)], capture_output=True, text=True, check=True).stdout.strip()
    secs, whole, size = seconds(v), sum(seconds(folder / x) for x in names), v.stat().st_size / MB
    level, peak = measure(v)
    proof = [dict(name=name, ok=bool(ok), note=note) for name, ok, note in (
        ('Length', abs(secs - whole) < 2, f'{secs:.1f} seconds, {len(names)} sketches'),
        ('Picture', pic == '1920,1080', pic.replace(',', ' by ')),
        ('File size', size < 380, f'{size:.0f} MB'),
        ('Loudness', -16 <= level <= -12.5 and peak <= -.3, f'{level:.1f} LUFS (YouTube plays at -14), peak {peak:.1f} dB'))]
    (folder / 'proof.json').write_text(json.dumps(proof, ensure_ascii=False))
    for p in proof:
        print('OK  ' if p['ok'] else 'BAD ', p['name'], '|', p['note'])
    print(v)
    if not all(p['ok'] for p in proof):
        stop('Something needs fixing before it’s sent.')


def do_reopen(path, ids):
    j = job_of(path.parent)
    if not j:
        stop('This folder isn’t one of Jarvis’s jobs.')
    code, r = ask('POST', '/api/tube/make', dict(op='reopen', id=j['id'], take=j['take'], parts=[x.strip() for x in ids.split(',')]))
    if code != 200:
        stop(f'Jarvis didn’t do that ({code}): {r}')
    print('Reopened. This job is over: run make.py take again for the first of those sketches.')


def do_send(path):
    folder, j = path.parent, job_of(path.parent)
    if not j:
        stop('This scene isn’t one of Jarvis’s jobs, so there’s nothing to send.')
    proof = json.loads((folder / 'proof.json').read_text())
    if not all(p['ok'] for p in proof):
        stop('A check failed. Fix it and run finish again.')
    if j.get('kind') != 'join':
        if (folder / 'video.mp4').stat().st_mtime < path.stat().st_mtime:
            stop('The scene changed after the video was finished. Film and finish it again.')
        code, r = ask('PUT', f'/api/tube/work/{j["id"]}', file=path, kind='text/plain; charset=utf-8')
        if code != 200:
            stop(f'Jarvis didn’t take the scene file ({code}): {r}')
    secs = next(p['note'] for p in proof if p['name'] == 'Length').split()[0]
    for n in range(4):
        code, r = ask('PUT', f'/api/tube/video/{j["id"]}?take={quote(j["take"])}&secs={secs}&proof={quote(json.dumps(proof, ensure_ascii=False))}', file=folder / 'video.mp4', kind='video/mp4')
        if code and code < 500:
            break
        time.sleep(10 * (n + 1))
    if code != 200:
        stop(f'Jarvis didn’t take the video ({code}): {r}')
    print('SENT. It’s on the Reviewer desk.')


def do_fail(path, why):
    j = job_of(path.parent)
    if not j:
        stop('This scene isn’t one of Jarvis’s jobs.')
    print(ask('POST', '/api/tube/make', dict(op='fail', id=j['id'], take=j['take'], why=why)))


def do_ready():
    import bpy, numpy, onnxruntime  # noqa: F401
    from kit import voices
    x = voices.say('Ready.', 'guy')
    if not .2 < len(x) / 24000 < 3:
        stop('The voice doesn’t sound right.')
    print('READY')


def main():
    if len(sys.argv) < 2 or sys.argv[1] in ('-h', '--help', 'help'):
        print(__doc__)
        return
    what, rest = sys.argv[1], sys.argv[2:]
    if what not in ('next', 'take', 'fail', 'wait') and PY.exists() and Path(sys.prefix) != ROOT / '.v':
        os.execv(PY, [str(PY), *sys.argv])
    sys.path.insert(0, str(ROOT))
    if what in ('next', 'take', 'ready', 'looks'):
        return {'next': do_next, 'take': do_take, 'ready': do_ready, 'looks': do_looks}[what]()
    steps = dict(voices=do_voices, sheet=do_sheet, film=do_film, _film=_film, _small=_small, wait=do_wait, redo=do_redo, finish=do_finish, send=do_send, fail=do_fail, join=do_join, reopen=do_reopen)
    if what not in steps or not rest:
        stop(__doc__)
    path = Path(rest[0]).resolve()
    if path.is_dir():
        path = path / 'scene.py'
    if what not in ('fail', 'join', 'send', 'reopen') and not path.exists():
        stop(f'{path} isn’t there.')
    steps[what](path, *rest[1:])


if __name__ == '__main__':
    main()
