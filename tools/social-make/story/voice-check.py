# 녹음을 받아 적어, 자른 토막마다 자막과 같은 말이 들어 있는지 본다: python voice-check.py <voice 폴더> [부분/전체]
import difflib, glob, json, os, re, subprocess, sys

import imageio_ffmpeg
import numpy as np
from faster_whisper import WhisperModel

folder = sys.argv[1]
part, parts = map(int, (sys.argv[2] if len(sys.argv) > 2 else '0/1').split('/'))
norm = lambda s: re.sub(r'[^가-힣0-9a-zA-Z]', '', re.sub(r'\[[^\]]*\]', '', s))
like = lambda a, b: difflib.SequenceMatcher(None, a, b).ratio()
def pcm(file):
    raw = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768


model = WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=4)
bad = 0
for i, f in enumerate(sorted(glob.glob(os.path.join(folder, '*.segs.json')))):
    if i % parts != part:
        continue
    segs = json.load(open(f, encoding='utf-8'))
    prompt = '카톡 대화를 읽는 짧은 한국어 문장들.'
    chunks, _ = model.transcribe(pcm(f.replace('.segs.json', '.mp3')), language='ko', word_timestamps=True, vad_filter=False, condition_on_previous_text=False, initial_prompt=prompt)
    words = [w for c in chunks for w in (c.words or [])]
    heard = [''.join(w.word for w in words if s['a'] - 0.12 <= (w.start + w.end) / 2 <= s['b'] + 0.12) for s in segs]
    for k, s in enumerate(segs):
        want, got = norm(s['text']), norm(heard[k])
        r = like(want, got)
        near = max([like(want, norm(heard[j])) for j in (k - 1, k + 1) if 0 <= j < len(segs)] or [0])
        if r < 0.45 or near > r + 0.1:
            bad += 1
            print(f"⚠ {os.path.basename(f)[:-10]} {s['id']} {s['key']} [{s['a']:.2f}~{s['b']:.2f}] 자막「{s['text']}」 들림「{heard[k].strip()}」 {r:.2f}")
    print(f"✔ {os.path.basename(f)[:-10]} {len(segs)}토막 확인")
print('눈여겨볼 것', bad)
