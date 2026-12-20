"""Exercise the real speech service, the chart, and the Chrome extension with isolated profiles."""
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
local = 'http://127.0.0.1:18765/'
chrome = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
media_args = ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream',
              '--use-fake-device-for-media-stream', '--no-proxy-server',
              '--use-file-for-fake-audio-capture=' + str(root/'web/example.wav') + '%noloop']

def check_devices(view):
    view.locator('#gesture').click()
    view.locator('#gesture[aria-pressed=true]').wait_for(timeout=45000)
    assert view.locator('#camera video').evaluate('e=>e.srcObject.active && !e.paused')
    view.locator('#listen').click()
    view.locator('#mode').get_by_text('正在听讲', exact=True).wait_for()
    view.locator('.dot').first.wait_for(timeout=60000)
    view.locator('#listen').click()
    view.locator('#mode').get_by_text('本次讨论', exact=True).wait_for(timeout=60000)
    view.locator('#gesture').click()
    assert view.locator('#camera video').evaluate('e=>e.srcObject===null')

def check_layout(page):
    stage,rail=page.locator('#share-stage'),page.locator('#insights')
    def geometry(width):
        page.set_viewport_size({'width':width,'height':800})
        a,b=stage.bounding_box(),rail.bounding_box()
        assert a['x']+a['width']<=b['x'] and a['width']>2*b['width'],(width,a,b)
    for width in [1024,1280,1600]:
        geometry(width)
    page.set_viewport_size({'width':1280,'height':800})
    count=page.locator('.dot').count()
    page.locator('#focus-share').click()
    assert rail.is_hidden() and stage.bounding_box()['width']>1200
    page.locator('#focus-share').click()
    assert rail.is_visible() and page.locator('.dot').count()==count
    for width in [322,390]:
        page.set_viewport_size({'width':width,'height':800})
        assert stage.bounding_box()['y']<rail.bounding_box()['y']
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.set_viewport_size({'width':1280,'height':800})

    # Chrome chooses only this isolated fixture tab. Verify its pixels reach the stage.
    fixture=page.context.new_page()
    fixture.set_content('<title>StageCaptureFixture</title><style>body{background:rgb(33,77,130)}</style><h1>Shared project document</h1>')
    page.bring_to_front()
    page.click('#choose-source')
    page.wait_for_function("document.getElementById('shared-video').videoWidth>0",timeout=16000)
    page.wait_for_function("""()=>{
        const v=document.querySelector('#shared-video');
        if (v.readyState<2) return false;
        const c=document.createElement('canvas'); c.width=c.height=1;
        const ctx=c.getContext('2d');ctx.drawImage(v,v.videoWidth/2,v.videoHeight/2,1,1,0,0,1,1);
        const pixel=ctx.getImageData(0,0,1,1).data;
        return [33,77,130].every((expected,i)=>Math.abs(expected-pixel[i])<8);
    }""",timeout=8000)
    page.locator('.dot').first.click()
    assert page.locator('#shared-video').is_visible() and page.locator('#follow').is_visible()
    page.click('#sample')
    page.locator('#mode').get_by_text('走查试讲 · 实时生成').wait_for()
    page.locator('.dot').first.wait_for(timeout=60000)
    assert page.locator('#shared-video').evaluate('v=>v.srcObject.active && v.videoWidth>0')
    assert page.locator('#sample-document').is_hidden()
    page.click('#listen')
    page.locator('#mode').get_by_text('本次讨论',exact=True).wait_for(timeout=60000)
    assert page.locator('#shared-video').is_visible()
    page.evaluate("window.capturedTrack=document.getElementById('shared-video').srcObject.getVideoTracks()[0]")
    page.click('#choose-source')
    assert page.evaluate("capturedTrack.readyState==='ended' && document.getElementById('shared-video').srcObject===null")
    assert page.locator('#sample-document').is_visible()
    page.click('#choose-source')
    page.wait_for_function("document.getElementById('shared-video').videoWidth>0")
    fixture.close()
    page.locator('#sample-document').wait_for(timeout=10000)
    assert page.locator('#shared-video').is_hidden()
    page.evaluate("""Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
        value:()=>Promise.reject(new DOMException('Cancelled','NotAllowedError'))})""")
    page.click('#choose-source')
    page.locator('#source-status').get_by_text('未选取共享源，可以重新选择。').wait_for()
    assert page.locator('#choose-source').is_enabled()
    print('Desktop split, compact layout, focus mode, isolated tab capture pixels and stream release passed.')

def check_recap(view):
    assert view.locator('#review').is_hidden()
    assert view.locator('#current-title').inner_text()=='预约入口'
    assert '还没有定' in view.locator('#current-summary').inner_text()
    assert view.locator('#context-label').inner_text()=='上次提到'
    assert '访问记录' in view.locator('#context-line').inner_text()
    assert view.locator('#recent-list h3 span').all_text_contents()==['改期后旧链接','取消预约通知']
    lines=view.locator('#recent-list p').all_text_contents()
    assert '时间' in lines[0] and '通知权限' in lines[1],lines
    assert view.locator('#recent-list').evaluate("""e=>e.scrollHeight<=e.clientHeight+1 &&
        e.getBoundingClientRect().bottom<=innerHeight && e.scrollWidth<=e.clientWidth""")

def record(page, replies, refresh):
    page.locator('.dot').first.wait_for()
    for w,h in [(1024,720),(1280,720),(1366,768),(1440,810)]:
        page.set_viewport_size({'width':w,'height':h})
        check_recap(page)
    page.screenshot(path=str(root/'共享布局.png'))
    page.set_viewport_size({'width':1280,'height':800})
    page.click('#sample')
    page.locator('#mode').get_by_text('走查试讲 · 实时生成').wait_for()
    encoder = subprocess.Popen([shutil.which('ffmpeg'),'-hide_banner','-loglevel','error','-y',
        '-f','image2pipe','-framerate','4','-vcodec','mjpeg','-i','pipe:0','-i',str(root/'web/example.wav'),
        '-map','0:v','-map','1:a','-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p',
        '-c:a','aac','-movflags','+faststart',str(root/'试讲实录.mp4')],stdin=subprocess.PIPE)
    start = time.monotonic()
    frame = 0
    reviewed = False
    returned = False
    seen = set()
    try:
        while time.monotonic()-start < 160:
            count = page.locator('.dot').count()
            if count in (2,5,7) and count not in seen:
                assert page.locator('#review').is_hidden()
                assert page.locator('#recent-list li').count()=={2:0,5:1,7:2}[count]
                if count==2:
                    assert page.locator('#context').is_visible()
                seen.add(count)
            if count>=7 and not reviewed:
                page.locator('.dot').first.click()
                original = page.locator('#quote').inner_text()
                reviewed = True
            if count>=8 and reviewed and not returned:
                assert page.locator('#quote').inner_text()==original
                assert page.locator('#current-title').inner_text()!='预约入口'
                page.locator('#follow').click()
                returned = True
            jpg = page.screenshot(type='jpeg',quality=79)
            end = max(frame+1,int((time.monotonic()-start)*4)+1)
            for _ in range(end-frame):
                encoder.stdin.write(jpg)
            frame = end
            if page.locator('#mode').inner_text()=='本次讨论':
                for _ in range(6): encoder.stdin.write(jpg)
                break
            time.sleep(max(0,start+frame/4-time.monotonic()))
        else:
            raise TimeoutError('Recorded meeting did not finish')
    finally:
        encoder.stdin.close()
        assert encoder.wait()==0
    assert returned and seen=={2,5,7}, (seen,page.locator('#status').text_content(), page.locator('#meta').text_content())
    check_recap(page)
    result = []
    dots = sorted(page.locator('.dot').all(),key=lambda dot:float(dot.get_attribute('data-at')))
    assert len(dots)==len(replies)
    for i,(dot,reply) in enumerate(zip(dots,replies)):
        dot.click()
        p = dict(reply.json(),id='p'+str(i+1),kind='point',text=page.locator('#quote').inner_text(),
                 at=round(float(dot.get_attribute('data-at'))),end=round(float(dot.get_attribute('data-end'))))
        result.append(p)
    titles=page.locator('.row-head').all_text_contents()
    tagged=page.locator('.dot.signaled').all()
    print(json.dumps({'topics':titles,'count':len(dots),'cued':[d.get_attribute('aria-label') for d in tagged]},ensure_ascii=True),flush=True)
    assert len(dots)>=8 and len(tagged)==2
    cues=json.loads((root/'web/cues.json').read_text(encoding='utf-8-sig'))
    assert [d.get_attribute('data-topic') for d in tagged]==['agenda-1','agenda-2']
    assert cues[0]['at'] < float(tagged[0].get_attribute('data-at'))
    assert float(tagged[1].get_attribute('data-at')) <= cues[1]['at'] <= float(tagged[1].get_attribute('data-end'))
    assert dots[0].get_attribute('data-topic')==dots[-1].get_attribute('data-topic')
    assert any(p['engine']=='qwen' for p in result)
    if refresh:
        result.extend(cues)
        (root/'web/preview.json').write_text(json.dumps(sorted(result,key=lambda x:x['at']),ensure_ascii=False,indent=2),encoding='utf-8')
    page.click('#follow')
    page.screenshot(path=str(root/'画布实录.png'))
    for width in [380,322]:
        page.set_viewport_size({'width':width,'height':800})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.locator('.dot').first.click()
        assert page.locator('#current-title').is_visible() and page.locator('#follow').is_visible()
        page.locator('#follow').click()

with sync_playwright() as api:
    if '--extension' in sys.argv:
        ext=str(root/'extension')
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
            ctx=api.chromium.launch_persistent_context(profile,channel='chromium',headless=True,
                args=media_args+['--disable-extensions-except='+ext,'--load-extension='+ext])
            worker=next(iter(ctx.service_workers),None) or ctx.wait_for_event('serviceworker')
            panel_path=worker.evaluate('(async()=>({opt:await chrome.sidePanel.getOptions({}), behavior:await chrome.sidePanel.getPanelBehavior()}))()')
            assert panel_path['behavior']['openPanelOnActionClick']
            ext_origin=worker.url.rsplit('/',1)[0]
            page=ctx.new_page();page.set_viewport_size({'width':380,'height':800})
            page.goto(ext_origin+'/'+panel_path['opt']['path'])
            view=page.frame_locator('#workspace')
            view.locator('.dot').first.wait_for()
            assert view.locator('#share-stage').is_hidden()
            for width in (322,380):
                page.set_viewport_size({'width':width,'height':800})
                check_recap(view)
            # The cross-origin frame can have layout before its paint is composited.
            page.bring_to_front()
            for _ in range(8):
                view.locator('#insights').evaluate("""() => new Promise(resolve =>
                    requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))""")
                snapshot=page.screenshot()
                if len(snapshot)>10000:
                    break
            assert len(snapshot)>10000, 'Side panel did not paint'
            (root/'侧栏预览.png').write_bytes(snapshot)
            check_devices(view)
            # The toolbar action is outside the test page. Exercise the native opening API
            # under a real click and verify Chromium creates a separate side panel target.
            page.evaluate("""async() => {
                const win=await chrome.windows.getCurrent(), b=document.createElement('button');
                b.id='native-probe'; b.textContent='Open'; b.style.cssText='position:fixed;top:0';
                b.onclick=()=>chrome.sidePanel.open({windowId:win.id}).then(()=>b.dataset.opened='yes');
                document.body.append(b);
            }""")
            page.click('#native-probe')
            page.locator('#native-probe[data-opened=yes]').wait_for()
            session=ctx.new_cdp_session(page)
            targets=session.send('Target.getTargets')['targetInfos']
            assert sum(t['url']==page.url for t in targets)>=2
            ctx.close()
        print('Extension side panel configuration, rendering, real camera model and ASR on fake devices passed.')
    else:
        args=media_args if '--layout' not in sys.argv else [
            '--auto-select-tab-capture-source-by-title=StageCaptureFixture',
            '--autoplay-policy=no-user-gesture-required','--no-proxy-server']
        browser=api.chromium.launch(executable_path=chrome,headless=True,args=args)
        context=browser.new_context(viewport={'width':1280,'height':800},device_scale_factor=1)
        page=context.new_page()
        errors=[]; replies=[]
        page.on('pageerror',lambda exc:errors.append(str(exc)))
        page.on('response',lambda r:replies.append(r) if r.url.endswith('/api/concept') else None)
        page.goto(local);page.locator('#sample').wait_for()
        if '--layout' in sys.argv:
            page.locator('.dot').first.wait_for()
            check_layout(page)
        elif '--devices' in sys.argv:
            check_devices(page)
        else:
            record(page,replies,'--refresh-preview' in sys.argv)
        assert not errors,errors
        browser.close()
