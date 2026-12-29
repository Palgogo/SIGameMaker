"""Actual board-preview UI: separate imports, selections, previews and live conflict.
Neutral fixtures only. Set CHROMIUM_PATH for a non-Playwright browser.
"""
import base64, hashlib, json, os, socket, subprocess, tempfile, time, urllib.error, urllib.request, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
NS='https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd'
PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==')
def make(path,name):
    def item(r,i):
        return f'<question price="{i*100}" type="simple"><params><param name="question" type="content"><item type="text" waitForFinish="True">{name} question {r}-{i}</item><item type="image" isRef="True" waitForFinish="True">neutral.png</item></param><param name="answerDuration">7</param><param name="answer" type="content"><item type="image" isRef="True" waitForFinish="True">neutral.png</item><item type="text" waitForFinish="True">{name} reveal {r}-{i}</item></param></params><right><answer>{name} answer {r}-{i}</answer></right></question>'
    rounds=''.join(f'<round name="Round {r}" type="standard"><themes><theme name="Theme {r}"><questions>{item(r,1)}{item(r,2)}</questions></theme></themes></round>' for r in [1,2])
    with zipfile.ZipFile(path,'w') as archive:
        archive.writestr('content.xml',f'<package xmlns="{NS}" name="{name}" version="5" id="{name}"><rounds>{rounds}</rounds></package>')
        archive.writestr('Images/neutral.png',PNG)
def wait_server(url):
    for _ in range(120):
        try:return urllib.request.urlopen(url,timeout=.5)
        except OSError:time.sleep(.1)
    raise RuntimeError('server not ready')
def opt(page,name):return page.locator(f'[data-action="{name}"]')
def tab(page,name):return page.locator('[data-workspace-tabs] [data-action="workspace-open"]').filter(has_text=name)
def ready(page):expect(page.locator('#save-status')).to_have_text('Сохранено на NUC',timeout=20000)
def set_file(page,source,name):
    page.locator('#import-file').set_input_files(str(source))
    expect(page.locator('.studio-pack-name')).to_contain_text(name,timeout=30000)
    ready(page)
def sha(value):return hashlib.sha256(value).hexdigest()
with tempfile.TemporaryDirectory() as value:
    d=Path(value);a=d/'alpha.siq';b=d/'beta.siq';make(a,'Alpha');make(b,'Beta')
    source_hashes=[sha(a.read_bytes()),sha(b.read_bytes())]
    with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    addr=f'http://127.0.0.1:{port}'
    proc=subprocess.Popen(['node','server.mjs'],cwd=ROOT,env={**os.environ,'DATA_DIR':str(d/'data'),'PORT':str(port),'HOST':'127.0.0.1','WORKSPACE_PREVIEW':'1'})
    def api(path,method='GET',body=None):
        data=None if body is None else json.dumps(body).encode()
        req=urllib.request.Request(addr+path,data=data,method=method,headers={'X-Quiz-Workspace':'1','Content-Type':'application/json'})
        with urllib.request.urlopen(req,timeout=10) as res:return json.load(res)
    def catalog():return api('/api/workspace')['drafts']
    def doc(name):return api('/api/workspace/drafts/'+next(x['id'] for x in catalog() if x['name']==name))
    def q(doc,r=0,i=0):return doc['current']['rounds'][r]['themes'][0]['questions'][i]
    def live_answer(document,r,i,value):
        if os.environ.get('LIVE_BACKEND')=='1':
            return api('/api/workspace/drafts/'+document['id']+'/apply','POST',{'revision':document['revision'],'operations':[{'op':'setQuestion','questionId':q(document,r,i)['id'],'fields':{'answer':value}}],'dryRun':False})
        q(document,r,i)['answer']=value
        return api('/api/workspace/drafts/'+document['id'],'PUT',document)
    try:
        wait_server(addr).close()
        with sync_playwright() as pw:
            options={'args':['--no-sandbox','--disable-dev-shm-usage']}
            if os.environ.get('CHROMIUM_PATH'):options['executable_path']=os.environ['CHROMIUM_PATH']
            browser=pw.chromium.launch(**options)
            context=browser.new_context(viewport={'width':1440,'height':900},accept_downloads=True,reduced_motion='reduce' if os.environ.get('REDUCED_MOTION')=='1' else 'no-preference')
            page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(addr)
            expect(opt(page,'workspace-migrate')).to_be_visible(timeout=10000)
            assert not api('/api/workspace')['migrated']
            dismissed=[]
            def decline(dialog):
                dialog.dismiss();dismissed.append(True)
            page.once('dialog',decline)
            opt(page,'workspace-migrate').click()
            for _ in range(100):
                if dismissed:break
                page.wait_for_timeout(50)
            assert dismissed and not api('/api/workspace')['migrated']
            page.once('dialog',lambda dialog:dialog.accept())
            opt(page,'workspace-migrate').click()
            expect(page.locator('[data-workspace-retain]')).to_be_visible(timeout=15000)
            page.locator('[data-workspace-retain]').check()
            set_file(page,a,'Alpha')
            aid=doc('Alpha')['id'];original=doc('Alpha')['originalImportId'];report=api('/api/workspace/import-attempts/'+original)
            assert report['status']=='accepted' and report['sha256']==source_hashes[0]
            expect(page.locator('[data-audience-preview]')).to_contain_text('Alpha question 1-1')
            assert 'Alpha answer' not in page.locator('[data-audience-preview]').inner_text()
            opt(page,'audience-next').click();expect(page.locator('[data-audience-preview] img')).to_be_visible()
            opt(page,'audience-mode').filter(has_text='Ответ').click()
            expect(page.locator('[data-audience-preview] img')).to_be_visible()
            opt(page,'audience-next').click();expect(page.locator('[data-audience-preview]')).to_contain_text('Alpha reveal 1-1')
            opt(page,'select-round').nth(1).click()
            opt(page,'board-question').nth(1).click()
            expect(page.locator('#correct-answer')).to_have_value('Alpha answer 2-2')
            page.locator('#correct-answer').fill('Alpha edited');ready(page)
            assert q(doc('Alpha'),1,1)['answer']=='Alpha edited'
            if os.environ.get('LIVE_BACKEND')=='1':
                for _ in range(80):
                    focus=api('/api/workspace/context')
                    if focus and focus.get('draftId')==aid and focus.get('questionId')==q(doc('Alpha'),1,1)['id']:break
                    page.wait_for_timeout(100)
                else:raise AssertionError('selected cells not published through real context API')
                initial_session=focus['session']
            page.locator('[data-workspace-retain]').uncheck()
            set_file(page,b,'Beta')
            assert len(catalog())==2 and doc('Beta').get('originalImportId') is None
            assert len(api('/api/workspace/import-attempts')['attempts'])==1
            expect(tab(page,'Alpha')).to_be_visible()
            tab(page,'Alpha').click()
            expect(page.locator('#correct-answer')).to_have_value('Alpha edited')
            page.locator(f'[data-workspace-tabs] [data-action="workspace-close"][data-id="{aid}"]').click()
            expect(page.locator('.studio-pack-name')).to_contain_text('Beta')
            assert len(catalog())==2
            opt(page,'workspace-library').click()
            page.locator(f'#dialog [data-action="workspace-open"][data-id="{aid}"]').click()
            expect(page.locator('#correct-answer')).to_have_value('Alpha edited')
            page.reload()
            expect(page.locator('#correct-answer')).to_have_value('Alpha edited',timeout=15000)
            if os.environ.get('LIVE_BACKEND')=='1':
                for _ in range(80):
                    focus=api('/api/workspace/context')
                    # A reload creates a new editor session. The last
                    # persisted focus from the previous page can already
                    # refer to Alpha; do not address that retired session.
                    if focus and focus.get('session')!=initial_session and focus.get('draftId')==aid and focus.get('questionId')==q(doc('Alpha'),1,1)['id']:break
                    page.wait_for_timeout(100)
                else:raise AssertionError('no new browser session focus after reload')
                session=focus['session'];beta=doc('Beta');target={'draftId':beta['id'],'roundId':beta['current']['rounds'][1]['id'],'themeId':beta['current']['rounds'][1]['themes'][0]['id'],'questionId':q(beta,1,1)['id']}
                # Sending focus to the retired session must not redirect
                # this new browser instance, even though it becomes global.
                api('/api/workspace/context','PUT',{'session':initial_session,**target})
                page.wait_for_timeout(1600)
                expect(page.locator('.studio-pack-name')).to_contain_text('Alpha')
                api('/api/workspace/context','PUT',{'session':session,**target})
                expect(page.locator('.studio-pack-name')).to_contain_text('Beta',timeout=20000)
                expect(page.locator('#correct-answer')).to_have_value('Beta answer 2-2')
                # Same-session CLI-style focus is followed; another session does not move this browser.
                alpha=doc('Alpha');target_a={'draftId':aid,'roundId':alpha['current']['rounds'][1]['id'],'themeId':alpha['current']['rounds'][1]['themes'][0]['id'],'questionId':q(alpha,1,1)['id']}
                api('/api/workspace/context','PUT',{'session':'another-browser',**target_a})
                page.wait_for_timeout(1600);expect(page.locator('.studio-pack-name')).to_contain_text('Beta')
                api('/api/workspace/context','PUT',{'session':session,**target_a})
                expect(page.locator('#correct-answer')).to_have_value('Alpha edited',timeout=20000)
            # Live remote change via independently revisioned API, no reload by user.
            live_answer(doc('Alpha'),1,1,'Agent edit')
            expect(page.locator('#correct-answer')).to_have_value('Agent edit',timeout=15000)
            # Keep focus while an independent newer write arrives; local save must preserve conflict copy.
            page.locator('#correct-answer').focus()
            live_answer(doc('Alpha'),1,1,'Remote winner')
            page.locator('#correct-answer').fill('Local unsaved');expect(opt(page,'workspace-rescue')).to_be_visible(timeout=20000)
            assert q(doc('Alpha'),1,1)['answer']=='Remote winner'
            if os.environ.get('LIVE_BACKEND')=='1':
                api('/api/workspace/context','PUT',{'session':session,**target})
                page.wait_for_timeout(1600);expect(page.locator('#correct-answer')).to_have_value('Local unsaved')
            opt(page,'workspace-rescue').click()
            expect(page.locator('.studio-pack-name')).to_contain_text('локальная копия',timeout=20000)
            expect(page.locator('#correct-answer')).to_have_value('Local unsaved')
            assert q(doc('Alpha'),1,1)['answer']=='Remote winner'
            assert len(catalog())==3
            # Responsive visual bounds at three sizes; capture optional private screenshots.
            expect(page.locator('#toast')).not_to_have_class('visible',timeout=7000)
            for w,h in [(1440,900),(1280,720),(390,844)]:
                page.set_viewport_size({'width':w,'height':h})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),(w,page.evaluate('document.documentElement.scrollWidth'))
                assert page.evaluate('document.querySelector(".studio-round-bar").getBoundingClientRect().right <= innerWidth+1')
                expect(opt(page,'select-round').nth(1)).to_be_visible()
                if os.environ.get('SCREENSHOT_DIR'):
                    Path(os.environ['SCREENSHOT_DIR']).mkdir(parents=True,exist_ok=True)
                    page.screenshot(path=str(Path(os.environ['SCREENSHOT_DIR'])/f'workspace-{w}.png'),full_page=False)
            req=urllib.request.Request(addr+'/api/workspace/originals/'+source_hashes[0],headers={'X-Quiz-Workspace':'1'})
            assert urllib.request.urlopen(req).read()==a.read_bytes()
            assert [sha(a.read_bytes()),sha(b.read_bytes())]==source_hashes
            # Rapid consecutive explicit selection cannot silently drop a file.
            g=d/'gamma.siq';h=d/'delta.siq';make(g,'Gamma');make(h,'Delta')
            page.locator('#import-file').set_input_files(str(g))
            expect(page.locator('.studio-pack-name')).to_contain_text('Gamma',timeout=20000)
            page.locator('#import-file').set_input_files(str(h))
            expect(page.locator('.studio-pack-name')).to_contain_text('Delta',timeout=30000)
            assert len(catalog())==5
            expect(page.locator('[data-workspace-tabs] [data-action="import"]')).to_be_enabled(timeout=10000)
            broken=d/'broken.siq';broken.write_bytes(b'neutral invalid archive')
            page.locator('[data-workspace-retain]').check()
            page.locator('#import-file').set_input_files(str(broken))
            expect(page.get_by_text('Проблемы импорта',exact=True)).to_be_visible(timeout=20000)
            failed=next(item for item in api('/api/workspace/import-attempts')['attempts'] if item['filename']=='broken.siq')
            assert failed['status']=='failed' and failed['sha256']==sha(broken.read_bytes())
            assert api('/api/workspace/import-attempts/'+failed['id'])['report']['issueCount']>0
            assert len(catalog())==5
            page.locator('#dialog [data-action="close-dialog"]').first.click()
            expect(page.locator('.studio-pack-name')).to_contain_text('Delta')
            assert not errors,errors
            browser.close()
        print('PASS workspace preview UI: explicit migration, independent imports, original opt-in report, audience preview, selection, close/reopen, live revision, conflict copy and responsive bounds')
    finally:proc.terminate();proc.wait(timeout=5)
