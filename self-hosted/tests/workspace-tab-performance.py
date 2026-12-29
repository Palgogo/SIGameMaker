"""Actual browser performance gate; neutral deterministic PNGs, not private packs.
BASELINE=1 reports reference timings without new cache assertions.
"""
import base64, json, os, random, socket, struct, subprocess, tempfile, time, urllib.request, zipfile, zlib
from pathlib import Path
from statistics import median
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
NS='https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd'
COUNT=int(os.environ.get('PERF_MEDIA_COUNT','80'))
def png(seed):
    r=random.Random(seed);w=h=256
    def chunk(kind,body):return struct.pack('>I',len(body))+kind+body+struct.pack('>I',zlib.crc32(kind+body)&0xffffffff)
    raw=b''.join(b'\0'+r.randbytes(w*3) for _ in range(h))
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b'')
def make(path,name,seed):
    with zipfile.ZipFile(path,'w') as archive:
        themes=[]
        for t in range((COUNT+4)//5):
            items=[]
            for i in range(t*5,min(t*5+5,COUNT)):
                f=f'media-{i}.png';archive.writestr('Images/'+f,png(seed+i))
                items.append(f'<question price="{100*(i%5+1)}" type="simple"><params><param name="question" type="content"><item type="image" isRef="True" waitForFinish="True">{f}</item></param><param name="answer" type="content"><item type="text" waitForFinish="True">{name} Reveal {i}</item></param></params><right><answer>{name} Answer {i}</answer></right></question>')
            themes.append(f'<theme name="Theme {t}"><questions>{"".join(items)}</questions></theme>')
        archive.writestr('content.xml',f'<package xmlns="{NS}" name="{name}" version="5" id="{name}"><rounds><round name="Round 1" type="standard"><themes>{"".join(themes)}</themes></round></rounds></package>')
def wait_server(url):
    for _ in range(120):
        try:return urllib.request.urlopen(url,timeout=.5)
        except OSError:time.sleep(.1)
    raise RuntimeError('server not ready')
def opt(page,name):return page.locator(f'[data-action="{name}"]')
def tab(page,name):return page.locator('[data-workspace-tabs] [data-action="workspace-open"]').filter(has_text=name)
def ready(page):expect(page.locator('#save-status')).to_have_text('Сохранено на NUC',timeout=30000)
def set_file(page,source,name):
    page.locator('#import-file').set_input_files(str(source))
    expect(page.locator('.studio-pack-name')).to_contain_text(name,timeout=90000)
    ready(page);expect(opt(page,'import').first).to_be_enabled(timeout=30000)
baseline=os.environ.get('BASELINE')=='1'
with tempfile.TemporaryDirectory() as value:
    d=Path(value);a=d/'alpha.siq';b=d/'beta.siq';make(a,'Alpha',0);make(b,'Beta',10000)
    with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    addr=f'http://127.0.0.1:{port}'
    proc=subprocess.Popen(['node','server.mjs'],cwd=ROOT,env={**os.environ,'DATA_DIR':str(d/'data'),'PORT':str(port),'HOST':'127.0.0.1','WORKSPACE_PREVIEW':'1'})
    def api(path,method='GET',body=None):
        data=None if body is None else json.dumps(body).encode()
        req=urllib.request.Request(addr+path,data=data,method=method,headers={'X-Quiz-Workspace':'1','Content-Type':'application/json'})
        with urllib.request.urlopen(req,timeout=30) as res:return json.load(res)
    def catalog():return api('/api/workspace')['drafts']
    def doc(name):return api('/api/workspace/drafts/'+next(x['id'] for x in catalog() if x['name']==name))
    def q(document,i=0):return document['current']['rounds'][0]['themes'][0]['questions'][i]
    try:
        wait_server(addr).close()
        with sync_playwright() as pw:
            options={'args':['--no-sandbox','--disable-dev-shm-usage']}
            if os.environ.get('CHROMIUM_PATH'):options['executable_path']=os.environ['CHROMIUM_PATH']
            browser=pw.chromium.launch(**options);context=browser.new_context(viewport={'width':1440,'height':900})
            page=context.new_page();errors=[];requests=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('request',lambda r:requests.append((r.method,r.url)))
            page.goto(addr);page.once('dialog',lambda dialog:dialog.accept());opt(page,'workspace-migrate').click()
            expect(page.locator('[data-workspace-retain]')).to_be_visible(timeout=15000)
            set_file(page,a,'Alpha')
            page.locator('#correct-answer').fill('Alpha edited');ready(page)
            set_file(page,b,'Beta')
            def switches(name,answer):
                start=len(requests);t0=time.perf_counter()
                tab(page,name).click()
                expect(page.locator('#correct-answer')).to_have_value(answer,timeout=60000)
                elapsed=(time.perf_counter()-t0)*1000
                expect(page.locator('[data-audience-preview] img')).to_be_visible()
                delta=requests[start:];blob=sum('/api/blob/' in url and m=='GET' for m,url in delta)
                docs=sum('/api/workspace/drafts/' in url and m=='GET' for m,url in delta)
                writes=sum(('/api/blob/' in url or '/api/workspace/drafts/' in url) and m=='PUT' for m,url in delta)
                return elapsed,blob,docs,writes
            samples=[]
            for i in range(4):
                samples.extend([switches('Alpha','Alpha edited'),switches('Beta','Beta Answer 0')])
            print(json.dumps({'baseline':baseline,'media_per_pack':COUNT,'archive_bytes':[a.stat().st_size,b.stat().st_size],'warm_switches':samples,'median_ms':round(median(x[0] for x in samples),2)},indent=2),flush=True)
            if not baseline:
                assert all(x[1:]==(0,0,0) for x in samples),samples
                # Loose timing guard avoids CPU runner flakiness; request-count
                # bound is the deterministic latency regression assertion.
                assert median(x[0] for x in samples)<750,samples
                switches('Alpha','Alpha edited')
                expect(opt(page,'undo')).to_be_enabled();opt(page,'undo').click();ready(page)
                expect(page.locator('#correct-answer')).to_have_value('Alpha Answer 0')
                switches('Beta','Beta Answer 0');switches('Alpha','Alpha Answer 0')
                expect(opt(page,'redo')).to_be_enabled();opt(page,'redo').click();ready(page)
                expect(page.locator('#correct-answer')).to_have_value('Alpha edited')
                # Remote update to an INACTIVE cached draft: poll observes new
                # revision without download, opening must fetch current model
                # but no existing media, and old local history must not replay.
                switches('Beta','Beta Answer 0')
                alpha=doc('Alpha');api('/api/workspace/drafts/'+alpha['id']+'/apply','POST',{'revision':alpha['revision'],'operations':[{'op':'setQuestion','questionId':q(alpha)['id'],'fields':{'answer':'Remote edit'}}],'dryRun':False})
                page.wait_for_timeout(2200)
                stale=switches('Alpha','Remote edit');assert stale[1:]==(0,1,0),stale
                expect(opt(page,'undo')).to_be_disabled()
                # Switching immediately after local input must wait for save.
                page.locator('#correct-answer').fill('Immediately saved')
                switches('Beta','Beta Answer 0');switches('Alpha','Immediately saved');ready(page)
                assert q(doc('Alpha'))['answer']=='Immediately saved'
                page.reload();expect(page.locator('#correct-answer')).to_have_value('Immediately saved',timeout=60000)
                expect(page.locator('[data-audience-preview] img')).to_be_visible()
                assert not errors,errors
            browser.close()
        print('PASS actual browser tab performance and preservation')
    finally:proc.terminate();proc.wait(timeout=5)
