#!/usr/bin/env python3
"""Capture public demo screenshots from the actual isolated editor.

Requires Node.js 24, Python Playwright, Pillow and a compatible siq-pack.
Never points at a running editor or reads a user's pack or profile.
"""
import argparse
import io
import json
import os
import random
import shlex
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
NS = 'https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd'


def planet_png():
    """Original diagram, not a photograph or third-party media."""
    img = Image.new('RGB', (840, 480), '#091c36')
    d = ImageDraw.Draw(img)
    rng = random.Random(37)
    for _ in range(120):
        x, y = rng.randrange(840), rng.randrange(480)
        size = rng.choice([1, 1, 1, 2])
        color = rng.choice(['#537599', '#9eb6cd', '#d2e0ee'])
        d.ellipse((x, y, x + size, y + size), fill=color)
    # Rear rings, then disk, then front ring arcs.
    ring = Image.new('RGBA', (720, 250))
    rd = ImageDraw.Draw(ring)
    for pad, color, width in [(6, '#a68563', 10), (22, '#e8d2a5', 20), (49, '#c6a37a', 13), (66, '#edddb9', 18)]:
        rd.ellipse((pad, pad, 720-pad, 250-pad), outline=color, width=width)
    tilted = ring.rotate(13, resample=Image.Resampling.BICUBIC, expand=True)
    ring_pos = ((840-tilted.width)//2, (480-tilted.height)//2)
    img.paste(tilted, ring_pos, tilted)
    disk = Image.new('RGBA', (256, 256))
    dd = ImageDraw.Draw(disk)
    for y in range(256):
        shade = 0.90 + .10 * (1-y/255)
        band = [(214, 161, 98), (241, 209, 147), (189, 133, 87), (225, 188, 132)][y//23 % 4]
        dd.line((0, y, 255, y), fill=tuple(int(c*shade) for c in band), width=1)
    mask = Image.new('L', disk.size)
    ImageDraw.Draw(mask).ellipse((0, 0, 255, 255), fill=255)
    img.paste(disk.convert('RGB'), (292, 112), mask)
    front = Image.new('RGBA', ring.size)
    fd = ImageDraw.Draw(front)
    for pad, color, width in [(6, '#a68563', 10), (22, '#e8d2a5', 20), (49, '#c6a37a', 13), (66, '#edddb9', 18)]:
        fd.arc((pad, pad, 720-pad, 250-pad), 0, 180, fill=color, width=width)
    front = front.rotate(13, resample=Image.Resampling.BICUBIC, expand=True)
    img.paste(front, ring_pos, front)
    out = io.BytesIO(); img.save(out, format='PNG', optimize=True)
    return out.getvalue()


# Explicitly authored, reusable sample questions. No archival or private pack data.
SOLAR = [('Which planet is best known for its broad rings?', 'Saturn'), ('Which star is closest to Earth?', 'The Sun'), ('What is the largest planet?', 'Jupiter'), ('Which planet has the shortest year?', 'Mercury'), ('Name Earth’s natural satellite.', 'The Moon')]
GEOGRAPHY = [('What is the capital of Portugal?', 'Lisbon'), ('Which ocean is the largest?', 'Pacific Ocean'), ('Which country has the city of Kyoto?', 'Japan'), ('Which river flows through Budapest?', 'Danube'), ('Which continent contains the Gobi Desert?', 'Asia')]
SCIENCE = [('What gas do plants absorb in photosynthesis?', 'Carbon dioxide'), ('What is the freezing point of water in Celsius?', '0 °C'), ('What force keeps planets in orbit?', 'Gravity'), ('What is the chemical symbol for gold?', 'Au'), ('What instrument measures atmospheric pressure?', 'Barometer')]
LANDMARKS = [('Which city is home to the Colosseum?', 'Rome'), ('In which country is Machu Picchu?', 'Peru'), ('Which city has the Golden Gate Bridge?', 'San Francisco'), ('Which country is home to the Taj Mahal?', 'India'), ('Where is the ancient city of Petra?', 'Jordan')]
CULTURE = [('How many strings does a standard violin have?', 'Four'), ('Which board game uses black and white stones?', 'Go'), ('What language is primarily spoken in Brazil?', 'Portuguese'), ('What is the name for a poem of fourteen lines?', 'Sonnet'), ('Which instrument usually has 88 keys?', 'Piano')]


def make_pack(path, name, rounds, illustrated=False):
    def question(theme, idx, clue, answer, price):
        illustration = illustrated and theme == 'Solar system' and idx == 0
        media = '<item type="image" isRef="True" waitForFinish="True">planet.png</item>' if illustration else ''
        reveal = '<param name="answer" type="content"><item type="text" waitForFinish="True">Saturn — the sixth planet from the Sun.</item></param>' if illustration else ''
        return (f'<question price="{price}" type="simple"><params><param name="question" type="content"><item type="text" waitForFinish="True">{escape(clue)}</item>{media}</param><param name="answerDuration">7</param>{reveal}</params><right><answer>{escape(answer)}</answer></right></question>')
    xml = []
    for rname, themes in rounds:
        body = []
        for theme, questions in themes:
            items = ''.join(question(theme, i, *q, (i+1)*100) for i, q in enumerate(questions))
            body.append(f'<theme name={quoteattr(theme)}><questions>{items}</questions></theme>')
        xml.append(f'<round name={quoteattr(rname)} type="standart"><themes>{"".join(body)}</themes></round>')
    with zipfile.ZipFile(path, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('content.xml', f'<package xmlns="{NS}" name={quoteattr(name)} version="5" id={quoteattr(name)}><rounds>{"".join(xml)}</rounds></package>')
        if illustrated:
            archive.writestr('Images/planet.png', planet_png())


def api(addr, path):
    req = urllib.request.Request(addr+path, headers={'X-Quiz-Workspace':'1'})
    with urllib.request.urlopen(req, timeout=5) as res:
        return json.load(res)


def opt(page, action):
    return page.locator(f'[data-action="{action}"]')


def capture(page, path):
    expect(page.locator('#save-status')).to_have_text('Сохранено на NUC', timeout=20000)
    expect(page.locator('#toast')).not_to_have_class('visible', timeout=7500)
    page.wait_for_timeout(250)
    page.screenshot(path=str(path), animations='disabled')


def animation(frames, output, command, status):
    """Only real browser frames. A separate footer explains the real CLI call."""
    font = ImageFont.truetype('DejaVuSans.ttf', 20)
    mono = ImageFont.truetype('DejaVuSansMono.ttf', 16)
    w = 1152; h = 720; footer = 112
    result = []
    for i, frame in enumerate(frames):
        img = Image.open(io.BytesIO(frame)).convert('RGB').resize((w,h), Image.Resampling.LANCZOS)
        canvas = Image.new('RGB', (w,h+footer), '#111f2e')
        canvas.paste(img, (0,0)); d = ImageDraw.Draw(canvas)
        d.text((24,h+12), ['1 · Two independent drafts open','2 · Executing real siq-pack command','3 · '+status][i], fill='#dbeef7', font=font)
        # Wrap on argument boundaries; don't invent a fake terminal window.
        first = shlex.join(['siq-pack', *command[:6]]) + ' \\'
        second = '  ' + shlex.join(command[6:])
        d.text((24,h+46), first, fill='#8de4c8', font=mono)
        d.text((24,h+70), second, fill='#8de4c8', font=mono)
        result.append(canvas.quantize(colors=256, method=Image.Quantize.MEDIANCUT))
    result[0].save(output, save_all=True, append_images=result[1:], duration=[1600, 1100, 2600], loop=0, optimize=True, disposal=2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cli', default=shutil.which('siq-pack'), help='Compatible installed CLI or extracted release binary')
    parser.add_argument('--output', type=Path, default=ROOT/'docs/screenshots')
    args = parser.parse_args()
    if not args.cli:
        parser.error('install siq-pack or pass --cli /path/to/siq-pack')
    cli = str(Path(args.cli).resolve(strict=True))
    args.output.mkdir(parents=True, exist_ok=True)
    print(subprocess.check_output([cli,'--version'], text=True).strip(), flush=True)
    print('Maker source:', subprocess.check_output(['git','rev-parse','HEAD'], cwd=ROOT, text=True).strip(), flush=True)
    with tempfile.TemporaryDirectory(prefix='maker-public-demo-') as name:
        temp = Path(name); weekend = temp/'weekend.siq'; archive = temp/'archive.siq'
        make_pack(weekend, 'Weekend Quiz', [('Warm-up', [('Solar system', SOLAR), ('Geography', GEOGRAPHY), ('Everyday science', SCIENCE)]), ('Deep dive', [('Culture', CULTURE)])], illustrated=True)
        make_pack(archive, 'Question Archive', [('Discovery', [('World landmarks', LANDMARKS), ('Culture', CULTURE)])])
        broken = temp/'malformed-demo.siq'; broken.write_bytes(b'Not a ZIP archive: deliberate import-error demonstration')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0)); addr = f'http://127.0.0.1:{sock.getsockname()[1]}'
        env = {**os.environ,'DATA_DIR':str(temp/'data'),'HOST':'127.0.0.1','PORT':addr.rsplit(':',1)[1],'WORKSPACE_PREVIEW':'1'}
        proc = subprocess.Popen(['node','server.mjs'], cwd=ROOT/'self-hosted', env=env)
        try:
            for _ in range(100):
                try:
                    urllib.request.urlopen(addr,timeout=.5).close(); break
                except OSError:
                    time.sleep(.1)
            else:
                raise RuntimeError('Isolated server did not launch')
            cli_env = {**os.environ,'SIQ_WORKSPACE_PROFILE_DIR':str(temp/'profiles')}
            cli_env.pop('SIQ_WORKSPACE_PROFILE',None)
            with sync_playwright() as pw:
                options = {'args':['--no-sandbox','--disable-dev-shm-usage']}
                if os.environ.get('CHROMIUM_PATH'):
                    options['executable_path'] = os.environ['CHROMIUM_PATH']
                browser = pw.chromium.launch(**options)
                page = browser.new_page(viewport={'width':1440,'height':900}, reduced_motion='reduce')
                errors=[]; page.on('pageerror', lambda e: errors.append(str(e)))
                page.goto(addr)
                page.once('dialog',lambda dialog:dialog.accept())
                opt(page,'workspace-migrate').click()
                expect(page.locator('[data-workspace-retain]')).to_be_visible(timeout=15000)
                for file, pack in [(archive,'Question Archive'),(weekend,'Weekend Quiz')]:
                    page.locator('#import-file').set_input_files(str(file))
                    expect(page.locator('.studio-pack-name')).to_contain_text(pack,timeout=30000)
                    expect(page.locator('#save-status')).to_have_text('Сохранено на NUC',timeout=20000)
                expect(page.locator('[data-workspace-tabs] [data-action="workspace-open"]').filter(has_text='Question Archive')).to_be_visible()
                expect(page.locator('[data-audience-preview]')).to_contain_text(SOLAR[0][0])
                capture(page,args.output/'workspace-board.png')
                opt(page,'audience-next').click()
                expect(page.locator('[data-audience-preview] img')).to_be_visible()
                expect(page.locator('[data-audience-preview] img')).to_have_js_property('complete',True)
                assert page.locator('[data-audience-preview] img').evaluate('el => el.naturalWidth') > 0
                capture(page,args.output/'workspace-question.png')
                opt(page,'audience-mode').filter(has_text='Ответ').click()
                expect(page.locator('[data-audience-preview]')).to_contain_text('Saturn — the sixth planet from the Sun.')
                capture(page,args.output/'workspace-answer.png')
                opt(page,'audience-mode').filter(has_text='Вопрос').click()
                page.set_viewport_size({'width':390,'height':844})
                page.evaluate('window.scrollTo(0,0)')
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
                capture(page,args.output/'workspace-mobile.png')
                page.set_viewport_size({'width':1440,'height':900})
                page.evaluate('window.scrollTo(0,0)')
                expect(page.locator('.studio-board')).not_to_contain_text('World landmarks')
                # Explicit local profile; never uses user's profile or old port default.
                subprocess.run([cli,'ws','--url',addr,'--profile','demo','p','set','--pack','Weekend Quiz','--round','Warm-up'],env=cli_env,check=True,capture_output=True)
                command=['ws','--profile','demo','copy-theme','--from-pack','Question Archive','--from-round','Discovery','--theme','World landmarks','--execute']
                draft = next(x for x in api(addr,'/api/workspace')['drafts'] if x['name']=='Weekend Quiz')
                old_revision = draft['revision']; source=next(x for x in api(addr,'/api/workspace')['drafts'] if x['name']=='Question Archive')
                # Keep the existing browser page. Watch for navigation to prove no reload.
                navigations=[]; page.on('framenavigated',lambda frame:navigations.append(frame.url) if frame==page.main_frame else None)
                before=page.screenshot(animations='disabled')
                real=subprocess.Popen([cli,*command],env=cli_env,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
                during=page.screenshot(animations='disabled')
                stdout,stderr=real.communicate(timeout=30)
                assert real.returncode==0,(stdout,stderr)
                response=json.loads(stdout); assert response['ok'] and not response.get('dryRun',False),response
                expect(page.locator('.studio-board')).to_contain_text('World landmarks',timeout=20000)
                new=next(x for x in api(addr,'/api/workspace')['drafts'] if x['name']=='Weekend Quiz')
                unchanged=next(x for x in api(addr,'/api/workspace')['drafts'] if x['name']=='Question Archive')
                assert new['revision']==old_revision+1,(old_revision,new)
                assert unchanged['revision']==source['revision'],(source,unchanged)
                assert not navigations,navigations
                page.wait_for_timeout(250)
                after=page.screenshot(animations='disabled')
                animation([before,during,after],args.output/'cli-live-copy.gif',command,'Theme appears live · no reload')
                print(f'PASS CLI copy-theme: one revision {old_revision} → {new["revision"]}, source unchanged, browser updated without navigation',flush=True)
                page.locator('[data-workspace-retain]').check()
                page.locator('#import-file').set_input_files(str(broken))
                expect(page.get_by_text('Проблемы импорта',exact=True)).to_be_visible(timeout=20000)
                page.screenshot(path=str(args.output/'import-review.png'),animations='disabled')
                attempts=api(addr,'/api/workspace/import-attempts')['attempts']
                assert any(x['filename']==broken.name and x['status']=='failed' for x in attempts),attempts
                assert len(api(addr,'/api/workspace')['drafts'])==2
                assert not errors,errors
                browser.close()
        finally:
            proc.terminate(); proc.wait(timeout=5)
    print('PASS: 5 PNG screenshots and one 3-frame GIF from the isolated workspace',flush=True)


if __name__ == '__main__':
    main()
