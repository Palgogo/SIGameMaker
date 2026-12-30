"""Neutral API-authored choices in an actual browser, then SIQ 5 reimport."""
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import urllib.request
import zipfile

from lxml import etree
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
PREFIX = '/api/workspace'
OPTIONS = [
    {'label': 'А', 'text': 'Первый'},
    {'label': 'Б', 'text': 'Второй & <ответ>'},
    {'label': 'В', 'text': 'Третий = ответ'},
    {'label': 'Г', 'text': 'Четвёртый'},
]
EDITED = [OPTIONS[3], OPTIONS[0], {'label': 'Д', 'text': 'Новый правильный'}, OPTIONS[2]]


with tempfile.TemporaryDirectory() as path:
    path = Path(path)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    addr = f'http://127.0.0.1:{port}'
    proc = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env={
        **os.environ, 'DATA_DIR': str(path / 'data'), 'PORT': str(port),
        'HOST': '127.0.0.1', 'WORKSPACE_PREVIEW': '1',
    })

    def request(endpoint, method='GET', value=None):
        data = None if value is None else json.dumps(value).encode()
        req = urllib.request.Request(addr + endpoint, data=data, method=method, headers={
            'X-Quiz-Workspace': '1', 'Content-Type': 'application/json',
        })
        return urllib.request.urlopen(req, timeout=10)

    def api(endpoint, method='GET', value=None):
        with request(endpoint, method, value) as response:
            return json.load(response)

    def apply(doc, *ops):
        return api(PREFIX + '/drafts/' + doc['id'] + '/apply', 'POST', {
            'revision': doc['revision'], 'dryRun': False, 'operations': ops,
        })

    def check_options(page, options, correct):
        expect(page.locator('.studio-option')).to_have_count(len(options), timeout=20000)
        assert page.locator('[data-option]').evaluate_all('(nodes)=>nodes.map(n=>n.value)') == [x['text'] for x in options]
        assert page.locator('input[name="correct-option"]:checked').input_value() == str(next(i for i, x in enumerate(options) if x['label'] == correct))
        assert not page.locator('[data-option-error]').inner_text()

    try:
        for i in range(100):
            try:
                request('/api/state').close()
                break
            except OSError:
                time.sleep(.1)
        else:
            raise RuntimeError('server not ready')
        api(PREFIX + '/migrate', 'POST', {'legacyRevision': 0})
        doc = api(PREFIX + '/drafts', 'POST', {
            'name': 'Choice QA',
            'current': {
                'id': 'neutral-pack', 'name': 'Choice QA', 'author': '', 'description': '',
                'difficulty': 0, 'language': 'ru-RU',
                'rounds': [{'id': 'neutral-round', 'name': 'Round', 'type': 'standard', 'themes': []}],
            }, 'media': [], 'merge': None,
        })
        doc = apply(doc, {'op': 'createTheme', 'roundId': 'neutral-round', 'name': 'Created Theme'})
        theme = doc['changes'][0]['themeId']
        doc = apply(doc, {'op': 'createQuestion', 'themeId': theme, 'price': 100, 'text': 'Neutral choice?',
                          'options': OPTIONS, 'correctOption': 'Б', 'comment': 'Private host note'})
        question = doc['changes'][0]['questionId']
        with sync_playwright() as pw:
            settings = {'args': ['--no-sandbox', '--disable-dev-shm-usage']}
            if os.environ.get('CHROMIUM_PATH'):
                settings['executable_path'] = os.environ['CHROMIUM_PATH']
            browser = pw.chromium.launch(**settings)
            context = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(addr)
            expect(page.locator('.studio-pack-name')).to_contain_text('Choice QA', timeout=20000)
            check_options(page, OPTIONS, 'Б')
            expect(page.locator('[data-audience-preview]')).to_contain_text('Neutral choice?')
            for option in OPTIONS:
                expect(page.locator('[data-audience-preview]')).to_contain_text(option['text'])
            # External agent transaction updates both spectator preview and
            # correct radio without a user refresh or opening a new DOM.
            doc = apply(doc, {'op': 'setQuestion', 'questionId': question,
                              'fields': {'options': EDITED, 'correctOption': 'Д'}})
            expect(page.locator('[data-option]').nth(2)).to_have_value('Новый правильный', timeout=20000)
            check_options(page, EDITED, 'Д')
            expect(page.locator('[data-audience-preview]')).to_contain_text('Новый правильный')
            page.locator('[data-action="audience-mode"]').filter(has_text='Ответ').click()
            expect(page.locator('[data-audience-preview]')).to_contain_text('Новый правильный')
            page.reload()
            check_options(page, EDITED, 'Д')
            # Actual server ZIP, validated against the repository's version-5 XSD.
            target = path / 'roundtrip.siq'
            with request(PREFIX + '/drafts/' + doc['id'] + '/export?revision=' + str(doc['revision'])) as exported:
                target.write_bytes(exported.read())
            with zipfile.ZipFile(target) as archive:
                xml = etree.fromstring(archive.read('content.xml'))
            schema = etree.XMLSchema(etree.parse(str(ROOT.parent / 'si-studio/docs/siq_5.xsd')))
            schema.assertValid(xml)
            page.locator('#import-file').set_input_files(str(target))
            expect(page.locator('#save-status')).to_have_text('Сохранено на NUC', timeout=20000)
            for _ in range(100):
                catalog = api(PREFIX)['drafts']
                if len(catalog) == 2:
                    break
                time.sleep(.1)
            else:
                raise AssertionError('exported SIQ did not import as an independent draft')
            restored = api(PREFIX + '/drafts/' + next(d['id'] for d in catalog if d['id'] != doc['id']))
            answer = restored['current']['rounds'][0]['themes'][0]['questions'][0]
            assert answer['options'] == EDITED and answer['correctOption'] == 'Д' and answer['answer'] == 'Новый правильный'
            assert answer['comment'] == 'Private host note'
            check_options(page, EDITED, 'Д')
            assert not errors, errors
            browser.close()
        print('PASS choice UI: API theme/question creation, live replacement, spectator/answer preview, reload, XSD and independent browser reimport')
    finally:
        proc.terminate()
        proc.wait(timeout=5)
