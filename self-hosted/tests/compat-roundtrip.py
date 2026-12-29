"""Private-data-free actual Chromium SIQ v5 roundtrip. Set SIQ_V5_XSD to pinned schema."""
import base64, copy, hashlib, json, os, socket, subprocess, tempfile, time, urllib.request, zipfile
from pathlib import Path
from lxml import etree as E
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
NS='https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd'
N={'s':NS}
SCHEMA=E.XMLSchema(E.parse(os.environ['SIQ_V5_XSD']))
PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg==')
XML=f'''<package xmlns="{NS}" name="Neutral" id="neutral" version="5" date="2000-01-02" restriction="18+" publisher="Example" difficulty="0" language="en-US" generator="Fixture" contactUri="https://example.invalid" logo="@logo.png"><tags><tag>test</tag></tags><info><authors><author>Alpha</author><author>Beta</author></authors><sources><source>source</source></sources><comments>description</comments><showmanComments>presenter</showmanComments><extension>extension</extension></info><rounds><round name="Round" type="standard"><themes><theme name="Theme"><questions><question price="175" type="simple"><params><param name="question" type="content"><item type="image" isRef="True" waitForFinish="False" duration="00:00:04">picture.png</item><item type="text" waitForFinish="True" duration="00:00:04">Caption</item></param><param name="answerDuration">7</param><param name="answer" type="content"><item type="image" isRef="True" waitForFinish="True" duration="00:00:03" placement="screen">picture.png</item></param></params><right><answer>Primary</answer><answer>
Alternative first
Alternative second</answer><answer>  alternative whitespace  </answer></right><wrong><answer>Wrong first
Wrong second</answer><answer>  wrong whitespace  </answer></wrong></question></questions></theme></themes></round></rounds></package>'''
PRICING={"version":1,"pricing":{"basePrice":140,"priceStep":35,"questions":3,"multiplyPrices":False},"rounds":[{"name":"Round","type":"interlude","questionPrice":175,"priceMultiplier":3}]}
CAPTIONS={"version":1,"captions":[[{"index":0,"text":"Caption"}]]}
def make(path,xml):
    manifest='<files>'+''.join(f'<file name="Images/{name}" hash="{hashlib.sha256(PNG).hexdigest().upper()}"/>' for name in ['logo.png','picture.png','unused.png'])+'</files>'
    xml=xml.replace('<info>',manifest+'<info>',1)
    SCHEMA.assertValid(E.fromstring(xml.encode()))
    with zipfile.ZipFile(path,'w') as z:
        z.writestr('content.xml',xml)
        z.writestr('Images/picture.png',PNG)
        z.writestr('Images/logo.png',PNG)
        z.writestr('Images/unused.png',PNG)
        z.writestr('SIGameMaker.json',json.dumps(PRICING))
        z.writestr('SIStudio-captions.json',json.dumps(CAPTIONS))
def projection(path):
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None
        x=E.fromstring(z.read('content.xml'));SCHEMA.assertValid(x)
        manifest=x.find('s:files',N);entries=manifest.findall('s:file',N)
        assert len(entries)==3
        assert {e.get('name') for e in entries}=={n for n in z.namelist() if n.startswith('Images/')}
        assert all(hashlib.sha256(z.read(e.get('name'))).hexdigest()==e.get('hash').lower() for e in entries)
        x.remove(manifest)
        logo=x.get('logo');assert logo.startswith('@')
        x.set('logo',hashlib.sha256(z.read('Images/'+logo[1:])).hexdigest())
        for item in x.xpath('.//s:item[@isRef="True"]',namespaces=N):
            item.text=hashlib.sha256(z.read('Images/'+item.text)).hexdigest()
        # XML attributes/element order normalized; semantic content and cardinality exact.
        return E.tostring(x,method='c14n'),json.loads(z.read('SIGameMaker.json')),json.loads(z.read('SIStudio-captions.json'))
def download(page,path):
    with page.expect_download() as dl:page.locator('[data-action="export"]').click()
    dl.value.save_as(path)
def opening(page,source,answer="Primary"):
    page.locator('#import-file').set_input_files(str(source))
    expect(page.locator('#correct-answer')).to_have_value(answer,timeout=20000)
with tempfile.TemporaryDirectory() as d:
    d=Path(d);source=d/'source.siq';make(source,XML);before=hashlib.sha256(source.read_bytes()).hexdigest()
    bad=d/'unsupported.siq';make(bad,XML.replace('type="image" isRef="True" waitForFinish="False"','type="html" isRef="True" waitForFinish="False"'))
    with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    addr=f'http://127.0.0.1:{port}'
    process=subprocess.Popen(['node','server.mjs'],cwd=ROOT,env={**os.environ,'DATA_DIR':str(d/'data'),'PORT':str(port),'HOST':'127.0.0.1'})
    try:
        for i in range(100):
            try:urllib.request.urlopen(addr,timeout=.5);break
            except OSError:time.sleep(.1)
        else:raise RuntimeError('server did not start')
        with sync_playwright() as pw:
            options={'args':['--no-sandbox','--disable-dev-shm-usage']}
            if os.environ.get('CHROMIUM_PATH'):options['executable_path']=os.environ['CHROMIUM_PATH']
            browser=pw.chromium.launch(**options)
            context=browser.new_context(accept_downloads=True)
            page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(addr);expect(page.locator('[data-action="import"]')).to_be_visible(timeout=10000)
            opening(page,source)
            one=d/'one.siq';download(page,one)
            expected=projection(source);assert projection(one)==expected
            page.locator('#correct-answer').fill('Edited primary')
            expect(page.locator('#save-status')).to_have_text('Сохранено на NUC',timeout=20000)
            two=d/'two.siq';download(page,two)
            assert projection(two)==(expected[0].replace(b'>Primary<',b'>Edited primary<'),*expected[1:])
            # Reopen the result in a fresh browser context via persisted draft first.
            context.close(); context=browser.new_context(accept_downloads=True);page=context.new_page();page.goto(addr)
            page.locator('[data-action="resume-pack"]').click()
            expect(page.locator('#correct-answer')).to_have_value('Edited primary')
            three=d/'three.siq';download(page,three);assert projection(three)==projection(two)
            # Actual reimport of the newly generated SIQ and edit only one alternative.
            page.locator('[data-action="home"]').last.click()
            page.once('dialog',lambda dialog:dialog.accept())
            opening(page,two,'Edited primary')
            if not page.locator('[data-action="answer-entry-edit"][data-answer-field="alternatives"][data-index="0"]').is_visible():
                page.locator('[data-action="toggle-answer-extra"]').click()
            page.locator('[data-action="answer-entry-edit"][data-answer-field="alternatives"][data-index="0"]').click()
            expect(page.locator('#answer-entry-input')).to_have_value('\nAlternative first\nAlternative second')
            page.locator('#answer-entry-form button[type=submit]').click()
            expect(page.locator('#answer-entry-form')).not_to_be_visible()
            unchanged=d/'unchanged.siq';download(page,unchanged)
            assert projection(unchanged)==projection(three)
            page.locator('[data-action="answer-entry-edit"][data-answer-field="alternatives"][data-index="0"]').click()
            page.locator('#answer-entry-input').fill('Edited alternative\nTwo lines')
            page.locator('#answer-entry-form button[type=submit]').click()
            expect(page.locator('#answer-entry-form')).not_to_be_visible()
            expect(page.locator('#save-status')).to_have_text('Сохранено на NUC',timeout=20000)
            four=d/'four.siq';download(page,four)
            expected4=projection(three)
            assert projection(four)==(expected4[0].replace(b'\nAlternative first\nAlternative second',b'Edited alternative\nTwo lines'),*expected4[1:])
            # Unsupported HTML is explicitly diagnosed; the source and saved draft remain intact.
            page.locator('[data-action="home"]').last.click()
            page.locator('#import-file').set_input_files(str(bad))
            expect(page.get_by_text('HTML нельзя перенести',exact=False)).to_be_visible(timeout=20000)
            assert hashlib.sha256(source.read_bytes()).hexdigest()==before
            with urllib.request.urlopen(urllib.request.Request(addr+'/api/state',headers={'X-Quiz-Workspace':'1'})) as state:
                assert json.load(state)['current']['rounds'][0]['themes'][0]['questions'][0]['answer']=='Edited primary'
            assert not errors,errors
            browser.close()
        print('PASS: official v5 XSD, exact XML semantic projection, metadata, sidecars, logo, media roles and hashes, individual answer edit, persisted draft, unsupported report and untouched original.')
    finally:process.terminate();process.wait(timeout=5)
