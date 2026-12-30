"""Public discovery and post-deploy verification without production credentials."""
import datetime as dt
import gzip
import json
import os
from pathlib import Path
import shutil
import subprocess as sp
import sys
import tempfile
import unittest
from unittest.mock import patch

import feed
import reconcile

NOW=dt.datetime(2026,12,30,tzinfo=dt.timezone.utc)
NEWEST=NOW+dt.timedelta(days=30)
SOON=NOW+dt.timedelta(days=6)
FINGERPRINT='A'*40


def release(tag,**kwargs):
    return {'tag_name':tag,'draft':False,'prerelease':False,'published_at':'2026-12-30T00:00:00Z',**kwargs}


def record(name,seq=100,commit='a'*40,day='2026.12.29'):
    base=f'{day}.{seq}'; short=commit[:7]; dv=f'{base}+g{short}-1';av=f'{base}.g{short}-1'
    return {'name':name,'repository':feed.REPOS[name],'tag':('v' if name=='sigamemaker' else 'siq-pack-v')+base,
            'source_commit':commit,'version':f'{day}+g{short}','sequence':seq,'debian_version':dv,'arch_version':av,
            'deb':{'filename':f'{name}_{dv}_amd64.deb','sha256':'b'*64},
            'arch':{'filename':f'{name}-{av}-x86_64.pkg.tar.zst','sha256':'c'*64}}


def identity(r):
    return {'tag':r['tag'],'commit':r['source_commit'],'release_id':1,'assets':[{'name':r[k]['filename'],'sha256':r[k]['sha256'],'bytes':42,'id':i} for i,k in enumerate(('deb','arch'))]}


def state():
    return {'schema_version':1,'mode':'release','fingerprint':FINGERPRINT,
            'current':{name:record(name) for name in feed.REPOS},'retained':{name:None for name in feed.REPOS}}


class Discovery(unittest.TestCase):
    def setUp(self):
        self.old=state();self.selected={name:identity(r) for name,r in self.old['current'].items()}
    def test_select_latest_numeric_and_stream(self):
        releases=[release('v2026.12.29.2'),release('v2026.12.29.10'),release('v2026.12.30.1',draft=True),
                  release('v2026.12.31.1',prerelease=True),release('v2026.12.30.1',published_at=None),
                  release('siq-pack-v2026.12.31.1'),release('v2026.12.30.001'),release('v2026.12.32.1'),
                  release('v2026.12.30.1/../unsafe'),release('v2026.12.30.1',draft=None)]
        self.assertEqual(reconcile.select_latest('sigamemaker',releases),'v2026.12.29.10')
        self.assertEqual(reconcile.select_latest('siq-pack',releases),'siq-pack-v2026.12.31.1')
    def test_no_stable(self):
        with self.assertRaises(feed.FeedError):reconcile.select_latest('sigamemaker',[release('v2026.12.30.1',draft=True)])
    def test_unchanged_refresh_and_manual(self):
        self.assertEqual(reconcile.decision(self.old,NEWEST,self.selected,NOW,False),'unchanged')
        self.assertEqual(reconcile.decision(self.old,SOON,self.selected,NOW,False),'expiry-refresh')
        self.assertEqual(reconcile.decision(self.old,NOW-dt.timedelta(days=1),self.selected,NOW,False),'expiry-refresh')
        self.assertEqual(reconcile.decision(self.old,NEWEST,self.selected,NOW,True),'manual-refresh')
    def test_partial_update_both_directions(self):
        for name in feed.REPOS:
            with self.subTest(name=name):
                selected={**self.selected,name:identity(record(name,101,'d'*40))}
                self.assertEqual(reconcile.decision(self.old,NEWEST,selected,NOW,False),'new-release')
    def test_downgrade_and_changed_same_version(self):
        for changed in [identity(record('siq-pack',99)),identity(record('siq-pack',100,'d'*40))]:
            with self.assertRaises(feed.FeedError):reconcile.decision(self.old,NEWEST,{**self.selected,'siq-pack':changed},NOW,False)
        changed={**self.selected['siq-pack'],'assets':[]}
        with self.assertRaises(feed.FeedError):reconcile.decision(self.old,NEWEST,{**self.selected,'siq-pack':changed},NOW,False)
    def test_initial_and_incomplete_selection(self):
        with self.assertRaises(feed.FeedError):reconcile.decision(None,None,self.selected,NOW,False)
        self.assertEqual(reconcile.decision(None,None,self.selected,NOW,True),'initial')
        with self.assertRaises(feed.FeedError):reconcile.make_plan(Path('/unused'),'v2026.12.29.100','')
    def test_plan_changes_if_prior_or_release_changes(self):
        def plan(previous,selected):
            with patch.object(reconcile,'verify_pages_config'),patch.object(reconcile,'api'),patch.object(reconcile,'prior',return_value=(self.old,previous,NEWEST)),patch.object(reconcile,'latest',side_effect=lambda n:selected[n]['tag']),patch.object(reconcile,'release_identity',side_effect=lambda n,t:selected[n]):
                return reconcile.make_plan(Path('/unused'),now=NOW)[1]
        previous={'state':'1'*64,'apt_release':'2'*64}
        digest=plan(previous,self.selected)
        self.assertNotEqual(digest,plan({**previous,'apt_release':'3'*64},self.selected))
        changed={**self.selected['siq-pack'],'release_id':99}
        self.assertNotEqual(digest,plan(previous,{**self.selected,'siq-pack':changed}))
        changed={**self.selected['siq-pack'],'assets':[dict(a,id=99) for a in self.selected['siq-pack']['assets']]}
        self.assertNotEqual(digest,plan(previous,{**self.selected,'siq-pack':changed}))
        self.assertEqual(digest,plan(previous,self.selected))
    def test_cli_preapproval_recheck(self):
        plan={'fingerprint':FINGERPRINT,'selected':self.selected,'previous':{'state':'1'*64,'apt_release':'2'*64}}
        digest='3'*64
        with patch.dict(os.environ),patch.object(reconcile,'make_plan',return_value=(plan,digest,'unchanged',NEWEST)),patch.object(reconcile.sp,'run'):
            with patch.object(sys,'argv',['reconcile.py','discover','--expect-plan',digest]):
                reconcile.main()
            with patch.object(sys,'argv',['reconcile.py','discover','--expect-plan','4'*64]),self.assertRaises(feed.FeedError):
                reconcile.main()
            with patch.object(sys,'argv',['reconcile.py','discover','--expect-plan','unsafe']),self.assertRaises(feed.FeedError):
                reconcile.main()
    def test_unsafe_release_assets(self):
        info=release('v2026.12.29.100',id=1,assets=[{'id':2,'name':'file.deb','digest':'sha256:'+'1'*64,'state':'uploaded','size':1}])
        for bad in [{'name':'../x'},{'name':'file-TEST-ONLY.deb'},{'digest':None},{'digest':'sha256:garbage'},{'size':feed.MAX_FILE+1},{'state':'new'}]:
            with self.subTest(bad=bad),patch.object(reconcile,'api',return_value={**info,'assets':[{**info['assets'][0],**bad}]}),patch.object(reconcile,'tag_commit',return_value='a'*40),self.assertRaises(feed.FeedError):
                reconcile.release_identity('sigamemaker','v2026.12.29.100')
        with self.assertRaises(feed.FeedError):reconcile.get('palgogo/../../unsafe',Path('/unused'))


class PublicVerification(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory()
        cls.root=Path(cls.temp.name);cls.site=cls.root/'site';cls.site.mkdir()
        cls.old_env=os.environ.get('GNUPGHOME')
        keyring=cls.root/'gpg';keyring.mkdir(mode=0o700);os.environ['GNUPGHOME']=str(keyring)
        sp.run(['gpg','--batch','--pinentry-mode','loopback','--passphrase','','--quick-generate-key','TEST ONLY Feed','rsa2048','sign','1d'],check=True,capture_output=True)
        cls.fp=next(line.split(':')[9] for line in sp.check_output(['gpg','--batch','--with-colons','--list-keys'],text=True).splitlines() if line.startswith('fpr:'))
        cls.patch=patch.object(reconcile,'PIN',cls.fp);cls.patch.start()
        cls.make_fixture()

    @classmethod
    def tearDownClass(cls):
        sp.run(['gpgconf','--kill','gpg-agent'],capture_output=True,check=False)
        if cls.old_env is None:os.environ.pop('GNUPGHOME',None)
        else:os.environ['GNUPGHOME']=cls.old_env
        cls.patch.stop();cls.temp.cleanup()

    @classmethod
    def write(cls,path,data):
        target=cls.site/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data);return target

    @classmethod
    def sign(cls,target,out,clear=False):
        sp.run(['gpg','--batch','--yes','--pinentry-mode','loopback','--passphrase','','--local-user',cls.fp,
                '--output',str(out),'--clearsign' if clear else '--detach-sign',str(target)],check=True,capture_output=True)

    @classmethod
    def make_fixture(cls):
        data=state();data['fingerprint']=cls.fp
        # These payloads are deliberately inert; actual package-manager HTTP
        # installs/upgrades are covered by the existing signed-test-feed jobs.
        for name,r in data['current'].items():
            for kind,base in [('deb','palgogo/apt/pool/main/'+name+'/'),('arch',reconcile.ARCH)]:
                p=r[kind];target=cls.write(base+p['filename'],(name+' '+kind+' TEST ONLY\n').encode());p['sha256']=feed.sha(target)
                if kind=='arch':cls.sign(target,target.with_suffix(target.suffix+'.sig'))
        statepath=cls.write('palgogo/feed-state.json',json.dumps(data).encode())
        cls.sign(statepath,statepath.with_suffix('.json.sig'))
        cls.write('palgogo/key.asc',sp.check_output(['gpg','--batch','--armor','--export',cls.fp]))
        rows=[]
        for suffix,payload in [('Packages',b'TEST ONLY\n'),('Packages.gz',gzip.compress(b'TEST ONLY\n',mtime=0))]:
            rel='main/binary-amd64/'+suffix
            path=cls.write(reconcile.APT+rel,payload);digest=feed.sha(path)
            rows.append(f' {digest} {len(payload)} {rel}')
            cls.write(reconcile.APT+'main/binary-amd64/by-hash/SHA256/'+digest,payload)
        until=dt.datetime.now(dt.timezone.utc)+dt.timedelta(days=30)
        release=cls.write(reconcile.APT+'Release',('Origin: Palgogo\nSuite: stable\nValid-Until: '+reconcile.email.utils.format_datetime(until,usegmt=True)+'\nSHA256:\n'+'\n'.join(rows)+'\n').encode())
        cls.sign(release,release.with_name('Release.gpg'));cls.sign(release,release.with_name('InRelease'),True)
        for name in ('palgogo.db','palgogo.files'):
            target=cls.write(reconcile.ARCH+name,b'TEST ONLY signed database\n')
            cls.sign(target,target.with_suffix(target.suffix+'.sig'))
        cls.expected=(feed.sha(statepath),feed.sha(release),feed.sha(cls.site/(reconcile.ARCH+'palgogo.db')))

    def verify(self,changed=None):
        def get(relative,target,limit=1024*1024):
            path=self.site/relative
            if not path.is_file():return False
            if relative==changed:target.write_bytes(path.read_bytes()+b'\nTAMPER')
            else:shutil.copyfile(path,target)
            return True
        with tempfile.TemporaryDirectory(dir=self.root) as td,patch.object(reconcile,'get',side_effect=get):
            reconcile.verify_live(Path(td),*self.expected)

    def test_signed_fixture_verifies(self):
        self.verify()
    def test_tampering_rejected(self):
        for path in ('palgogo/feed-state.json',reconcile.APT+'main/binary-amd64/Packages',
                     reconcile.APT+'InRelease',reconcile.ARCH+'palgogo.db',reconcile.ARCH+record('siq-pack')['arch']['filename']):
            with self.subTest(path=path),self.assertRaises((feed.FeedError,sp.CalledProcessError)):self.verify(path)


if __name__=='__main__':unittest.main()
