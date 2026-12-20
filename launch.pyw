import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

root = Path(__file__).resolve().parent
url = 'http://127.0.0.1:18765'
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def ready():
    try:
        with opener.open(url + '/api/status', timeout=2) as response:
            return response.status == 200 and b'"speech"' in response.read()
    except OSError:
        return False

if not ready():
    (root / 'runtime').mkdir(exist_ok=True)
    with (root / 'runtime/server.log').open('a', encoding='utf-8') as log:
        subprocess.Popen([sys.executable, str(root / 'server.py')], cwd=root, stderr=log, stdout=log,
                         creationflags=subprocess.CREATE_NO_WINDOW)
    for _ in range(60):
        if ready():
            break
        time.sleep(.5)
webbrowser.open(url)
