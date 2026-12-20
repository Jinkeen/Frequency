"""Local speech and concept service for the presenter canvas."""
import contextlib
import ctypes
import io
import json
import logging
import mimetypes
import os
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'web'
RUNTIME = ROOT / 'runtime'
HOST = '127.0.0.1'
PORT = 18765
ORIGIN = f'http://{HOST}:{PORT}'
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
asr_lock = threading.Lock()
llm_lock = threading.Lock()
speech = None
model_url = None
model_key = secrets.token_hex(24)
GRAMMAR = r'''root ::= "{\"title\":\"" chars "\",\"relation\":\"" ("main" | "detail") "\"}"
chars ::= [^"\\\n\r]{2,22}'''


def simplify(text):
    if os.name != 'nt' or not text:
        return text
    buf = ctypes.create_unicode_buffer(len(text) * 2 + 2)
    count = ctypes.windll.kernel32.LCMapStringW(0x804, 0x02000000, text, len(text), buf, len(buf))
    return buf.value if count else text


def load_speech():
    global speech
    if not all((RUNTIME / name).is_file() for name in ('sensevoice.onnx', 'tokens.txt')):
        logging.info('SenseVoice assets not installed. The sample preview is still available.')
        return
    try:
        sys.path.insert(0, str(RUNTIME / 'python'))
        import sherpa_onnx
        speech = sherpa_onnx.OfflineRecognizer.from_sense_voice(
            model=str(RUNTIME / 'sensevoice.onnx'), tokens=str(RUNTIME / 'tokens.txt'),
            num_threads=3, language='zh', use_itn=True)
    except Exception:
        logging.exception('SenseVoice initialization failed')


def request_model(path, payload=None, timeout=45):
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(model_url + path, data=data, headers={
        'Content-Type': 'application/json', 'Authorization': 'Bearer ' + model_key})
    with opener.open(req, timeout=timeout) as response:
        return json.load(response)


@contextlib.contextmanager
def local_model():
    global model_url
    exe = RUNTIME / 'llama-server.exe'
    model = RUNTIME / 'qwen.gguf'
    proc = None
    log = None
    try:
        if exe.is_file() and model.is_file() and model.stat().st_size > 100_000_000:
            with socket.socket() as sock:
                sock.bind((HOST, 0))
                port = sock.getsockname()[1]
            log = (RUNTIME / 'inference.log').open('w', encoding='utf-8')
            proc = subprocess.Popen([str(exe), '-m', str(model), '--host', HOST, '--port', str(port),
                                     '-t', '4', '-c', '2048', '-np', '1', '--api-key', model_key],
                                    stdout=log, stderr=log, cwd=RUNTIME,
                                    creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            model_url = f'http://{HOST}:{port}'
        yield
    finally:
        if proc and proc.poll() is None:
            proc.terminate()
            proc.wait(timeout=10)
        if log:
            log.close()


def extracted_title(source):
    cleaned = re.sub(r'^(?:嗯+|那么|然后呢?|也就是说|我们来看|我们今天讨论一个问题|接下来|比如说)[，,、：:\s]*', '', source)
    phrases = [s.strip(' ，。！？、') for s in re.split('[，,。；;！？]', cleaned) if s.strip()]
    if len(phrases) > 2 and len(phrases[0]) < 6 and phrases[0].startswith(('到了','至于','说到')):
        phrases = phrases[1:]
    phrases = [re.sub('^(?:这一点呢|那么接下来|这个时候|这时候|这时)(?:就)?', '', p) for p in phrases]
    phrases = [p for p in phrases if len(p) >= 3] or [cleaned]
    if len('，'.join(phrases)) <= 20:
        return '，'.join(phrases)
    def score(item):
        i, phrase = item
        penalty = 10 if re.search('^(比如说|到了|接下来|我们今天|也就是说|第一[个点]|原来是这样)', phrase) else 0
        action = 6 if re.search('使|让|呈现|可以|分解|导致|减少|变成|增加|需要|来自|产生|取决于|显露', phrase) else 0
        return min(len(phrase), 16) + action - penalty + i / 5
    return max(enumerate(phrases), key=score)[1][:22]


def copied_in_order(title, source):
    compact = lambda s: ''.join(c for c in s.casefold() if c.isalnum())
    original = iter(compact(source))
    return all(c in original for c in compact(title))


def summarize(source, previous):
    fallback = {'title': extracted_title(source), 'relation': 'main', 'engine': 'extract'}
    if not model_url:
        return fallback
    system = ('为听众从当前讲解中摘出标题。只从当前原话按顺序摘词，可删口头语、连词，可加标点。'
              '用6到16个字写具体要点或问题。不得换同义词或添加原话以外的知识。'
              'relation：新要点main，解释或例证detail。只输出JSON。')
    # Use the model's ChatML template and constrain its output to a small typed component.
    prompt = (f'<|im_start|>system\n{system}<|im_end|>\n'
              '<|im_start|>user\n{"上一要点":"城市热岛","当前讲解":"树冠可以挡住阳光，让路面降温。"}'
              '<|im_end|>\n<|im_start|>assistant\n{"title":"树冠挡住阳光，让路面降温","relation":"detail"}<|im_end|>\n'
              '<|im_start|>user\n{"上一要点":"雨水收集","当前讲解":"接下来说另一部分，我们用透水砖让积水渗入土里。"}'
              '<|im_end|>\n<|im_start|>assistant\n{"title":"透水砖让积水渗入土里","relation":"main"}<|im_end|>\n<|im_start|>user\n'
              + json.dumps({'上一要点': previous, '当前讲解': source}, ensure_ascii=False)
              + '<|im_end|>\n<|im_start|>assistant\n')
    try:
        with llm_lock:
            result = request_model('/completion', {'prompt': prompt, 'grammar': GRAMMAR,
                'temperature': 0, 'n_predict': 92, 'cache_prompt': True, 'stop': ['<|im_end|>']})
        generated = json.loads(result['content'])
        title = generated['title'].strip(' 。：，')
        fallback['relation'] = generated['relation']
        lost_negation = re.search(r'不(?:会|能|可能|足以|支持|代表|等于|再)|无法|不能|没有|并非', source)
        if (not 3 <= len(title) <= 18 or not copied_in_order(title, source)
                or (lost_negation and lost_negation.group() not in title)
                or set(re.findall(r'\d+(?:\.\d+)?', title)) - set(re.findall(r'\d+(?:\.\d+)?', source))):
            if lost_negation:
                clause = next((p for p in re.split('[，,。；;！？]',source) if lost_negation.group() in p), source)
                if len(clause) <= 24:
                    fallback['title'] = clause
            return fallback
        return {'title': title, 'relation': generated['relation'], 'engine': 'qwen'}
    except (OSError, ValueError, KeyError):
        logging.warning('Using source excerpt for one point')
        return fallback


def transcribe(body):
    import numpy as np
    with wave.open(io.BytesIO(body)) as f:
        if (f.getsampwidth(), f.getframerate(), f.getnchannels()) != (2, 16000, 1):
            raise ValueError('需要单声道 16 kHz WAV')
        samples = np.frombuffer(f.readframes(f.getnframes()), dtype='<i2').astype(np.float32) / 32768
    if not len(samples):
        return {'units': []}
    with asr_lock:
        stream = speech.create_stream()
        stream.accept_waveform(16000, samples)
        speech.decode_stream(stream)
        result = stream.result
    units, words = [], []
    tokens, times = result.tokens, result.timestamps
    for i, (token, at) in enumerate(zip(tokens, times)):
        if not words:
            start = at
        words.append(token.replace('▁', ' '))
        if re.search('[。！？!?；;]$', token.strip()) or i == len(tokens)-1:
            text = simplify(''.join(words)).strip()
            if len(text.strip('，。！？ ')) >= 2:
                units.append({'text': text, 'start': start, 'end': at})
            words.clear()
    return {'units': units}


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, content, mime='application/json; charset=utf-8'):
        body = content if isinstance(content, bytes) else json.dumps(content, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        if self.command != 'HEAD':
            try:
                self.wfile.write(body)
            except (ConnectionError, OSError):
                pass

    def trusted(self):
        return self.headers.get('Host') == f'{HOST}:{PORT}'

    def do_GET(self):
        if not self.trusted():
            return self.reply(403, {})
        route = urlsplit(self.path).path
        if route == '/api/status':
            ready = False
            if model_url:
                try:
                    ready = request_model('/health', timeout=1).get('status') == 'ok'
                except OSError:
                    pass
            return self.reply(200, {'speech': speech is not None, 'model': ready})
        path = (WEB / (route.lstrip('/') or 'index.html')).resolve()
        if WEB not in path.parents or not path.is_file():
            return self.reply(404, {})
        mime = {'.js':'text/javascript', '.mjs':'text/javascript', '.wasm':'application/wasm'}.get(path.suffix)
        self.reply(200, path.read_bytes(), mime or mimetypes.guess_type(path)[0] or 'application/octet-stream')

    do_HEAD = do_GET

    def do_POST(self):
        if not self.trusted() or self.headers.get('Origin') != ORIGIN:
            return self.reply(403, {})
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 1000000:
                return self.reply(413, {})
            self.connection.settimeout(15)
            body = self.rfile.read(length)
            if self.path == '/api/concept':
                req = json.loads(body)
                if not isinstance(req, dict) or not isinstance(req.get('text'), str):
                    return self.reply(400, {})
                text = req['text'].strip()
                if not 1 < len(text) <= 900:
                    return self.reply(400, {})
                return self.reply(200, summarize(text, str(req.get('previous', ''))[:140]))
            if self.path == '/api/transcribe':
                if speech is None:
                    return self.reply(503, {'error': '本地转写正在准备'})
                return self.reply(200, transcribe(body))
            self.reply(404, {})
        except (ValueError, EOFError, wave.Error):
            self.reply(400, {'error':'输入格式不正确'})
        except Exception:
            logging.exception('Local processing failed')
            self.reply(500, {'error':'本机处理失败'})


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    with ThreadingHTTPServer((HOST, PORT), Handler) as httpd, local_model():
        threading.Thread(target=load_speech, daemon=True).start()
        httpd.serve_forever()
