"""Records the lectures: src/content/lectures/*.json -> src/audio/<id>.mp3 and src/content/voices.json (the times).

Only for changing the voices or the text. Playing, building and testing the game do not need this.
Needs Python 3.10+, ffmpeg, and:  pip install kokoro-onnx soundfile
Model files (Kokoro, Apache 2.0), from https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0 :
  kokoro-v1.0.onnx and voices-v1.0.bin

  python scripts/record.py <folder with the model files> [lecture id ...]     no id: every lecture whose text changed
"""
import glob, json, os, re, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TIMES = os.path.join(ROOT, 'src/content/voices.json')
SR, FPS = 24000, 10                     # FPS: how often the mouth can move
VOICES = {'Carol': ('af_heart', 1.05), 'King': ('am_puck', 1.05)}

# ---- how to say the terms: the voice does not know most of them
LETTERS = dict(A='eɪ', B='biː', C='siː', D='diː', E='iː', F='ɛf', G='dʒiː', H='eɪtʃ', I='aɪ', K='keɪ', L='ɛl', M='ɛm', N='ɛn', O='oʊ', P='piː', Q='kjuː', R='ɑːɹ', S='ɛs', T='tiː', V='viː', X='ɛks')
def letters(word):
    out = [LETTERS[c] for c in word]
    mark = lambda p, m: re.sub(r'([aeiouɑɛɪɔʊoʌæ])', m + r'\1', p, count=1)
    return ''.join(mark(p, 'ˈ' if i == len(out) - 1 else 'ˌ') for i, p in enumerate(out))
SOUNDS = {t: letters(t.upper()) for t in ('IGMP', 'AV', 'AVB', 'AP', 'ACL', 'OSI', 'OSPF', 'LACP', 'CLI', 'PSE', 'QoS', 'CoS', 'BMCA', 'EF')}
SOUNDS |= {'VLAN': 'vˈiːlˌæn', 'VLANs': 'vˈiːlˌænz', 'vlan': 'vˈiːlˌæn', 'ProAV': 'pɹˌoʊ ˌeɪvˈiː', 'EEE': 'tɹˌɪpəl ˈiː', 'IEEE': 'ˌaɪ tɹˌɪpəl ˈiː', 'Audinate': 'ˈɔːdᵻnˌeɪt', 'Milan': 'mɪlˈɑːn',
  'AF41': letters('AF') + ' fˈɔːɹɾi wˈʌn', 'AES67': 'ˌeɪˌiːˈɛs sˌɪksti sˈɛvən'}
for std, last in {'802.1X': 'X', '802.1Q': 'Q', '802.1AS': 'AS', '802.3af': 'AF', '802.3at': 'AT', '802.3bt': 'BT'}.items():
    SOUNDS[std] = 'ˌeɪɾoʊtˈuː dˌɑːt ' + ('wˌʌn ' if '.1' in std else 'θɹˌiː ') + letters(last)
SOUNDS |= {w + ' live': p + ' lˈɪv' for w, p in {'frames': 'fɹˈeɪmz', 'packets': 'pˈækɪts', 'faults': 'fˈɔlts'}.items()}   # not as in "live video"
SOUNDS['dot1as'] = 'dˌɑːt wˌʌn ' + letters('AS')
TERM = re.compile(r'(?<![\w.])(' + '|'.join(re.escape(t) for t in sorted(SOUNDS, key=len, reverse=True)) + r')(?![\w])')

SMALL = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split()
def number(n):
    if n < 20: return SMALL[n]
    if n < 100: return TENS[n // 10] + ('-' + SMALL[n % 10] if n % 10 else '')
    return SMALL[n // 100] + ' ' + ('hundred' if n % 100 == 0 else 'oh ' + SMALL[n % 100] if n % 100 < 10 else number(n % 100))
def address(m):
    return ' dot '.join(number(int(p)) if p.isdigit() else p for p in m[0].split('/')[0].split('.')) + (' slash ' + number(int(m[0].split('/')[1])) if '/' in m[0] else '')
def spoken(text):
    text = re.sub(r'\b\d{1,3}(\.(\d{1,3}|x)){3}(/\d+)?|\b(169\.254|192\.168)\b', address, text)
    text = re.sub(r'\bM4(2|3)50\b', lambda m: 'M ' + ('forty-two' if m[1] == '2' else 'forty-three') + ' fifty', text)
    return text.replace('IEEE 1588', 'IEEE fifteen eighty-eight').replace('Port 443', 'Port four forty-three').replace('32768', 'thirty-two thousand, seven hundred and sixty-eight')
def phonemes(tok, text):
    out = ''
    for i, part in enumerate(TERM.split(spoken(text))):
        if i % 2: out += SOUNDS[part]; continue
        if not re.search(r'\w', part): out += part; continue
        head, tail = re.match(r'\s*', part)[0], re.search(r'\s*$', part)[0]
        out += head + tok.phonemize(part.strip(), 'en-us').strip() + tail
    return out

# ---- the sound
def quiet(sec): return np.zeros(int(sec * SR), dtype=np.float32)
def pop():       # when something new appears in the picture
    t = np.arange(int(.14 * SR)) / SR
    return .08 * np.sin(2 * np.pi * (620 * t + 992 * t * t)) * np.exp(-t * 32)
def appears(see, line):
    return line > 1 and any(isinstance(x, dict) and x.get('at', 1) == line for k, v in see.items() if isinstance(v, list) and k not in ('flows', 'names', 'hot', 'side') for x in v)
def mark(lecture):   # the same sum as in tests/voices.test.mjs: does the recording belong to this text?
    h = 5381
    for c in '\n'.join(t for s in lecture['scenes'] for t in s['say']).encode('utf-16-le')[::2]: h = (h * 33 + c) % 4294967296
    return h
def record(kokoro, lecture):
    out, cues, n = [quiet(.4)], [], int(.4 * SR)
    for s in lecture['scenes']:
        for i, line in enumerate(s['say']):
            who, text = ('King', line[6:]) if line.startswith('King: ') else ('Carol', line)
            voice, speed = VOICES[who]
            a, _ = kokoro.create(phonemes(kokoro.tokenizer, text), voice=voice, speed=speed, is_phonemes=True)
            a = np.asarray(a, dtype=np.float32); a *= .09 / np.sqrt((a ** 2).mean())
            c = np.concatenate([a, quiet(.6 if i == len(s['say']) - 1 else .25)])
            if appears(s['see'], i + 1): p = pop(); c[:len(p)] += p
            step = SR // FPS
            mouth = ''.join(str(min(9, int(np.sqrt((a[k:k + step] ** 2).mean()) / .16 * 9))) for k in range(0, len(a), step))
            cues.append([round(n / SR, 2), round(len(a) / SR, 2), mouth]); out.append(c); n += len(c)
    out.append(quiet(.5)); w = np.concatenate(out)
    path = os.path.join(ROOT, 'src/audio', f"{lecture['id']}.mp3")
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', 'volume=6dB,alimiter=limit=0.8:level=false',   # loud enough for a phone
        '-c:a', 'libmp3lame', '-b:a', '48k', '-map_metadata', '-1', path], input=(w * min(1, .97 / abs(w).max())).astype('<f4').tobytes(), check=True)
    return {'text': mark(lecture), 'secs': round(len(w) / SR, 2), 'cues': cues}

def main():
    from concurrent.futures import ProcessPoolExecutor
    lectures = [json.load(open(f, encoding='utf8')) for f in glob.glob(os.path.join(ROOT, 'src/content/lectures/*.json'))]
    times = json.load(open(TIMES)) if os.path.exists(TIMES) else {}
    ids = [int(x) for x in sys.argv[2:]]
    todo = [l for l in lectures if (l['id'] in ids if ids else times.get(str(l['id']), {}).get('text') != mark(l))]
    os.makedirs(os.path.join(ROOT, 'src/audio'), exist_ok=True)
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2)), initializer=start, initargs=(sys.argv[1],)) as pool:
        for l, r in zip(todo, pool.map(one, todo)):
            times[str(l['id'])] = r
            with open(TIMES, 'w') as f: f.write('{\n' + ',\n'.join(f'"{k}": ' + json.dumps(times[k], separators=(',', ':')) for k in sorted(times, key=int)) + '\n}\n')
            print(l['id'], l['title'], r['secs'], flush=True)
MODEL = None
def start(folder):
    global MODEL
    import onnxruntime as rt
    from kokoro_onnx import Kokoro
    o = rt.SessionOptions(); o.intra_op_num_threads = 1
    MODEL = Kokoro.from_session(rt.InferenceSession(os.path.join(folder, 'kokoro-v1.0.onnx'), o, providers=['CPUExecutionProvider']), os.path.join(folder, 'voices-v1.0.bin'))
def one(lecture): return record(MODEL, lecture)
if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit(__doc__)
    main()
