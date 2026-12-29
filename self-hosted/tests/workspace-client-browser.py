"""Exercise the actual workspace ES module with real Chromium and disposable API data."""
import os,socket,subprocess,tempfile,time,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as d:
    with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    addr=f'http://127.0.0.1:{port}'
    process=subprocess.Popen(['node','server.mjs'],cwd=ROOT,env={**os.environ,'DATA_DIR':d,'PORT':str(port),'HOST':'127.0.0.1','WORKSPACE_PREVIEW':'1'})
    try:
        for i in range(100):
            try:urllib.request.urlopen(addr+'/workspace-client.js',timeout=.5);break
            except OSError:time.sleep(.1)
        else:raise RuntimeError('server did not start')
        with sync_playwright() as pw:
            options={'args':['--no-sandbox','--disable-dev-shm-usage']}
            if os.environ.get('CHROMIUM_PATH'):options['executable_path']=os.environ['CHROMIUM_PATH']
            browser=pw.chromium.launch(**options)
            first=browser.new_context().new_page();second=browser.new_context().new_page();errors=[]
            for page in [first,second]:
                page.on('pageerror',lambda e: errors.append(str(e)))
                page.goto(addr+'/workspace-client.js')
            result=first.evaluate("""async () => {
                const {createWorkspaceClient}=await import('/workspace-client.js');
                const {importSIQ,exportSIQ}=await import('/siq.js');
                const {zipSync,strToU8,unzipSync}=await import('/vendor/fflate.js');
                const client=globalThis.client=createWorkspaceClient();
                const assert=(test,message)=>{if(!test)throw Error(message);};
                const begin=await client.probe();assert(begin.mode==='migration','preview should require explicit migration');
                await client.migrate(begin.legacy_revision);
                const xml='<package xmlns="https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd" name="Neutral" id="neutral" version="5"><rounds><round name="Round" type="standard"><themes><theme name="Theme"><questions><question price="100" type="simple"><params><param name="question" type="content"><item type="image" isRef="True" waitForFinish="True">neutral.png</item></param><param name="answer" type="content"><item type="image" isRef="True" waitForFinish="True">neutral.png</item></param></params><right><answer>Neutral answer</answer></right></question></questions></theme></themes></round></rounds></package>';
                const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6WQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
                const source=zipSync({'content.xml':strToU8(xml),'Images/neutral.png':bytes});
                const file=new File([source],'neutral.siq',{type:'application/zip'});
                const attempt=await client.beginImport(file,{retain:true});
                const parsed=importSIQ(source);
                await client.finishImport(attempt.id,{status:'accepted',report:{neutral:true}});
                const snapshot=await client.create({name:'Neutral',current:parsed.pack,media:parsed.media,merge:null,originalImportId:attempt.id});
                const before=await client.load(snapshot.id);
                assert(before.originalImportId===attempt.id,'provenance');
                const out=await exportSIQ(before.current,before.media);
                const reopened=importSIQ(out);
                assert(reopened.pack.rounds[0].themes[0].questions[0].answer==='Neutral answer','answer persisted');
                const encodedXml=new TextDecoder().decode(unzipSync(out)['content.xml']);
                assert((encodedXml.match(/type="image"/g)||[]).length===2,'question+answer roles');
                const original=new Uint8Array(await (await client.downloadOriginal(attempt.sha256)).arrayBuffer());
                assert(original.length===source.length&&original.every((v,i)=>v===source[i]),'exact original');
                globalThis.snapshot=before;
                return {id:before.id,revision:before.revision,sha:attempt.sha256};
            }""")
            second.evaluate("""async (id) => {
                const {createWorkspaceClient}=await import('/workspace-client.js');
                globalThis.peer=createWorkspaceClient();globalThis.stale=await peer.load(id);
            }""",result['id'])
            first.evaluate("""async () => {
                snapshot.current.rounds[0].themes[0].questions[0].answer='Remote edit';
                globalThis.snapshot=await client.save(snapshot);
            }""")
            conflict=second.evaluate("""async () => {
                const {isWorkspaceConflict}=await import('/workspace-client.js');
                stale.current.rounds[0].themes[0].questions[0].answer='Local kept';
                try {await peer.save(stale);throw Error('stale write accepted');}
                catch(error){
                    if(!isWorkspaceConflict(error)||error.localSnapshot.current.rounds[0].themes[0].questions[0].answer!=='Local kept')throw error;
                    const recovered=await peer.recoverConflict(error.localSnapshot,{name:'Recovered copy'});
                    return {id:recovered.id,answer:recovered.current.rounds[0].themes[0].questions[0].answer,revision:error.revision};
                }
            }""")
            assert conflict['id']!=result['id'] and conflict['answer']=='Local kept' and conflict['revision']==2,conflict
            assert first.evaluate("async ()=> (await client.load(snapshot.id)).current.rounds[0].themes[0].questions[0].answer")=='Remote edit'
            # Tamper only with the disposable server fixture, retaining size.
            blobs=list((Path(d)/'blobs').iterdir());assert len(blobs)==1,blobs
            stored=blobs[0];original=stored.read_bytes();corrupt=bytes([original[0]^255])+original[1:];assert len(corrupt)==len(original)
            stored.write_bytes(corrupt)
            try:
                rejected=first.evaluate("""async () => {
                    try {await client.load(snapshot.id);throw Error('corrupt blob accepted');}
                    catch(error){return {code:error.code,current:snapshot.current.rounds[0].themes[0].questions[0].answer,revision:snapshot.revision};}
                }""")
                assert rejected=={'code':'media_corrupt','current':'Remote edit','revision':2},rejected
            finally:stored.write_bytes(original)
            assert first.evaluate("async ()=> (await client.load(snapshot.id)).current.rounds[0].themes[0].questions[0].answer")=='Remote edit'
            assert not errors,errors
            browser.close()
        print('PASS actual Chromium workspace client: original SIQ import/re-export with question+answer image, exact archive SHA, independent contexts, stale-copy recovery and same-size media corruption rejection')
    finally:
        process.terminate();process.wait(timeout=10)
