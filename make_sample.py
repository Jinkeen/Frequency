"""Build the bundled, time-aligned Mandarin rehearsal using Windows voices."""
import json
import tempfile
import wave
from pathlib import Path

import win32com.client

web = Path(__file__).resolve().parent / 'web'
lines = [
    ('', '预约入口为什么难找？'),
    ('', '有些人翻过首页，才找到预约按钮。'),
    ('', '先看入口的访问记录，再决定要不要移动按钮。'),
    ('before', '取消预约后怎么通知用户？'),
    ('', '目前只有站内消息，用户容易错过。'),
    ('', '可以试试增加短信提醒，先核对通知权限。'),
    ('during', '改期以后旧链接还能用吗？'),
    ('', '我们要查一下，旧链接会不会仍然指向原来的时间。'),
    ('', '回到预约入口，这个按钮要不要移动还没有定。'),
]
voice = win32com.client.Dispatch('SAPI.SpVoice')
voice.Voice = next(x for x in voice.GetVoices() if 'Huihui' in x.GetDescription())
voice.Rate = 1
pcm = bytearray(b'\0\0' * 16000)
cues = []
with tempfile.TemporaryDirectory() as temp:
    for i, (cue, line) in enumerate(lines):
        path = Path(temp) / f'{i}.wav'
        stream = win32com.client.Dispatch('SAPI.SpFileStream')
        stream.Format.Type = 18
        stream.Open(str(path), 3)
        voice.AudioOutputStream = stream
        voice.Speak(line)
        stream.Close()
        with wave.open(str(path)) as sound:
            assert (sound.getframerate(), sound.getnchannels(), sound.getsampwidth()) == (16000, 1, 2)
            start = len(pcm) / 32
            if cue:
                cues.append({'at': start + (900 if cue == 'during' else -450), 'kind': 'topic'})
            pcm.extend(sound.readframes(sound.getnframes()))
            pcm.extend(b'\0\0' * 20000)
with wave.open(str(web / 'example.wav'), 'wb') as sound:
    sound.setparams((1, 2, 16000, 0, 'NONE', ''))
    sound.writeframes(pcm)
(web / 'cues.json').write_text(json.dumps(cues), encoding='utf-8')
print(f'{len(pcm)/32000:.2f}s; {cues}')
