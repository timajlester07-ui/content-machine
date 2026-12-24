"""Reads the lines out loud (Kokoro, on this computer, free) and works out when each one is said."""
import json
import re
import subprocess
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent.parent / 'voices'
VOICES = {'guy': 'am_michael', 'girl': 'af_bella'}
SR = 44100
FPS = 30
_IPA = [('ʔˌn̩', 'tn'), ('a^ɪ', 'I'), ('a^ʊ', 'W'), ('d^ʒ', 'ʤ'), ('e^ɪ', 'A'), ('t^ʃ', 'ʧ'), ('ɔ^ɪ', 'Y'), ('o^ʊ', 'O'), ('ə^l', 'ᵊl'), ('ʲ', ''), ('ɚ', 'əɹ'), ('ɜːɹ', 'ɜɹ'), ('ɜː', 'ɜɹ'),
        ('ɪə', 'iə'), ('r', 'ɹ'), ('ɐ', 'ə'), ('ɾ', 'T'), ('ʔ', 't'), ('ː', ''), ('^', '')]
_model = None


def _load():
    global _model
    if _model is None:
        import onnxruntime as ort
        o = ort.SessionOptions()
        o.intra_op_num_threads = 4
        _model = ort.InferenceSession(str(HERE / 'model.onnx'), o), json.load(open(HERE / 'tokenizer.json'))['model']['vocab']
    return _model


def _sounds(text):
    out = ''
    text = text.replace('’', "'").replace('…', '...').replace('—', ', ').replace(';', ',').replace(':', ',')
    for part in re.findall(r"[^.,!?]+|[.,!?]+", text):
        if part[0] in '.,!?':
            out = out.rstrip() + part[0] + ' '
            continue
        p = subprocess.run(['espeak-ng', '-q', '--ipa', '--tie=^', '-v', 'en-us', '--', part.strip()], capture_output=True, text=True, check=True).stdout.strip().replace('\n', ' ').replace('͡', '^')
        for a, b in _IPA:
            p = p.replace(a, b)
        out += p
    return out.strip()


def say(text, voice='guy', speed=1.0):
    """One line as a 24 kHz float array, with the silence around it trimmed."""
    model, vocab = _load()
    ids = [vocab[c] for c in _sounds(text) if c in vocab][:500]
    style = np.fromfile(HERE / f'{VOICES[voice]}.bin', dtype=np.float32).reshape(-1, 1, 256)[len(ids)]
    a = model.run(None, {'input_ids': np.array([[0, *ids, 0]], dtype=np.int64), 'style': style, 'speed': np.array([speed], dtype=np.float32)})[0].reshape(-1)
    k = np.where(abs(a) > .012)[0]
    return a[max(0, k[0] - 240):k[-1] + 1200] if len(k) else a


def save_wav(path, x, rate=SR):
    with wave.open(str(path), 'w') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())


def read_wav(path):
    with wave.open(str(path)) as w:
        return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768


def loudness(x, n):
    """How open a mouth should be on each frame, 0 to 1."""
    w = SR // FPS
    e = np.array([np.sqrt(np.mean(x[i * w:(i + 1) * w] ** 2)) if len(x[i * w:(i + 1) * w]) else 0 for i in range(n)])
    top = np.percentile(e, 92) or 1
    return [round(float(v), 3) for v in np.clip((e / top - .08) / .92, 0, 1)]


def clean(lines):
    """Check the scene's LINES and fill in what was left out."""
    out, seen = [], set()
    for n, l in enumerate(lines, 1):
        if not 4 <= len(l) <= 5:
            raise SystemExit(f"Line {n} should be ('n{n}', 'guy' or 'girl', 'what they say', pause before it in seconds, optional {{...}})")
        i, who, text, gap = l[:4]
        o = l[4] if len(l) == 5 else {}
        if not re.fullmatch(r'[a-z]\w*', i) or i in seen or i == 'end':
            raise SystemExit(f'Line {n}: "{i}" needs to be a new short name like n{n}')
        if who not in VOICES:
            raise SystemExit(f'Line {i}: the voice is "guy" or "girl", not "{who}"')
        if not str(text).strip() or not isinstance(gap, (int, float)):
            raise SystemExit(f'Line {i} needs words and a pause in seconds')
        if set(o) - {'speed', 'pitch', 'say'}:
            raise SystemExit(f'Line {i}: the only extras are speed, pitch and say')
        seen.add(i)
        out.append(dict(id=i, who=who, text=text.strip(), gap=float(gap), speed=float(o.get('speed', 1)), pitch=float(o.get('pitch', 1)), say=o.get('say') or text))
    if not out:
        raise SystemExit('The scene has no LINES.')
    return out


def record(lines, tail, folder):
    """Every line as <id>.wav plus time.json: when each starts, how long it runs and how loud it is on each frame."""
    folder.mkdir(parents=True, exist_ok=True)
    t, cues = 0.0, []
    for l in clean(lines):
        key = json.dumps([l['who'], l['say'], l['speed'], l['pitch']])
        wav, note = folder / f'{l["id"]}.wav', folder / f'{l["id"]}.key'
        if not (wav.exists() and note.exists() and note.read_text() == key):
            raw = folder / 'raw.wav'
            save_wav(raw, say(l['say'], l['who'], l['speed'] / l['pitch']), 24000)
            subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(raw), '-af', f'asetrate={int(24000 * l["pitch"])},aresample={SR},highpass=f=80,acompressor=threshold=-20dB:ratio=2.5,loudnorm=I=-16:TP=-2',
                            '-ar', str(SR), '-ac', '1', str(wav)], check=True)
            raw.unlink()
            note.write_text(key)
        x = read_wav(wav)
        d = len(x) / SR
        t += max(-1.0, l['gap'])
        t = max(0, t)
        cues.append(dict(id=l['id'], who=l['who'], text=l['text'], t=round(t, 3), d=round(d, 3), env=loudness(x, int(d * FPS) + 1)))
        t += d
    out = dict(cues=cues, end=round(t + tail, 3))
    (folder / 'time.json').write_text(json.dumps(out))
    return out
