#!/usr/bin/env python3
"""Read-only production discovery and verification. No secret key, no deployment."""
import argparse
import datetime as dt
import email.utils
import gzip
import hashlib
import json
import os
import re
import subprocess as sp
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

from feed import REPOS, SHA, COMMIT, SAFE, MAX_FILE, require, tag_value, version_value, load_json, sha
from promote import api, stable, tag_commit, verify_pages_config, FixedRedirect, SITE

# Same independently pinned maintainer key as arch-bootstrap.sh. Rotation is a
# reviewed source change, never a new trust anchor downloaded from the feed.
PIN = 'FAE0D6E21DF14D8CE45320F166382279DC48AEA8'
REFRESH_BEFORE = dt.timedelta(days=7)
APT = 'palgogo/apt/dists/stable/'
ARCH = 'palgogo/arch/x86_64/'


def get(relative, destination, limit=1024*1024):
    # All caller paths are constants or canonical filenames validated below.
    require(re.fullmatch(r'(?:[A-Za-z0-9][A-Za-z0-9._+\-]*/)*[A-Za-z0-9][A-Za-z0-9._+\-]*', relative) or relative=='',
            'invalid public feed path')
    req=urllib.request.Request(SITE+relative,headers={'Cache-Control':'no-cache','Pragma':'no-cache'})
    try:
        with urllib.request.build_opener(FixedRedirect()).open(req,timeout=60) as response:
            total=0
            with destination.open('wb') as out:
                while block:=response.read(1024*1024):
                    total+=len(block);require(total<=limit,'public feed response too large');out.write(block)
        return True
    except urllib.error.HTTPError as error:
        if error.code==404:return False
        raise


def need(relative,path,limit=1024*1024):
    require(get(relative,path,limit),f'missing public feed object {relative}')
    return path


def gpg_public(keyring,*args):
    return sp.run(['gpg','--batch','--no-autostart','--no-default-keyring','--keyring',str(keyring),*args],capture_output=True)


def import_key(work):
    key=need('palgogo/key.asc',work/'key.asc')
    # Decode directly to an isolated public-only keyring. No secret agent or
    # mutable signing keyring import (even when called from the signing job).
    keyring=work/'public.gpg'
    sp.run(['gpg','--batch','--no-autostart','--dearmor','--output',str(keyring),str(key)],check=True,capture_output=True)
    result=gpg_public(keyring,'--with-colons','--list-keys')
    require(result.returncode==0,'cannot inspect public feed key')
    primaries=[];pending=False
    for line in result.stdout.decode().splitlines():
        fields=line.split(':')
        if fields[0]=='pub':pending=True
        if pending and fields[0]=='fpr':primaries.append(fields[9]);pending=False
    require(primaries==[PIN],'public feed key differs from independently pinned primary')
    return keyring


def valid_signature(result):
    valid=[line.split() for line in result.stderr.decode().splitlines() if line.startswith('[GNUPG:] VALIDSIG ')]
    return result.returncode==0 and len(valid)==1 and (valid[0][2]==PIN or valid[0][-1]==PIN)


def verify_signed(keyring,data,sig):
    result=gpg_public(keyring,'--status-fd','2','--verify',str(sig),str(data))
    require(valid_signature(result),'public feed signature differs from independently pinned primary')


def validate_record(name,record):
    require(record.get('name')==name and record.get('repository')==REPOS[name] and COMMIT.fullmatch(record.get('source_commit','')),
            'invalid signed state source')
    date,seq,short=version_value(record.get('version'),record.get('sequence'))
    require(short==record['source_commit'][:7] and tag_value(name,record['tag'])==(date,seq),'signed state tag/version mismatch')
    deb=f'{date:%Y.%m.%d}.{seq}+g{short}-1'; arch=f'{date:%Y.%m.%d}.{seq}.g{short}-1'
    require(record.get('debian_version')==deb and record.get('arch_version')==arch,'invalid signed state native version')
    for kind,filename in [('deb',f'{name}_{deb}_amd64.deb'),('arch',f'{name}-{arch}-x86_64.pkg.tar.zst')]:
        package=record.get(kind,{})
        require(package.get('filename')==filename and SHA.fullmatch(package.get('sha256','')),'invalid signed state package name/digest')
    return date,seq


def read_state(path):
    state=load_json(path)
    require(state.get('schema_version')==1 and state.get('mode')=='release' and state.get('fingerprint')==PIN
            and set(state.get('current',{}))==set(REPOS) and set(state.get('retained',{}))==set(REPOS),
            'invalid production state')
    for name in REPOS:
        current=validate_record(name,state['current'][name])
        retained=state['retained'][name]
        if retained is not None:
            require(validate_record(name,retained)<current,'invalid retained release ordering')
    return state


def read_expiry(release):
    # The detached signature is verified by the caller before parsing.
    lines=release.read_text().splitlines()
    def field(name):
        values=[line[len(name)+2:] for line in lines if line.startswith(name+': ')]
        require(len(values)==1,f'expected one {name} field')
        return values[0]
    require(field('Origin')=='Palgogo' and field('Suite')=='stable','unexpected APT release identity')
    until=email.utils.parsedate_to_datetime(field('Valid-Until'))
    require(until.tzinfo is not None,'APT expiry missing timezone')
    return until


def prior(work,allow_initial=False):
    state=work/'state.json'; sig=work/'state.sig'
    has_state=get('palgogo/feed-state.json',state);has_sig=get('palgogo/feed-state.json.sig',sig)
    require(has_state==has_sig,'previous state/signature missing asymmetrically')
    if not has_state:
        require(allow_initial and not get('',work/'root.html'),'missing prior production state; explicit initial bootstrap only')
        return None,None,None
    keyring=import_key(work)
    verify_signed(keyring,state,sig)
    old=read_state(state)
    release=need(APT+'Release',work/'Release')
    verify_signed(keyring,release,need(APT+'Release.gpg',work/'Release.gpg'))
    return old,{'state':sha(state),'apt_release':sha(release)},read_expiry(release)


def latest(name):
    pages=json.loads(sp.check_output(['gh','api','--paginate','--slurp',f'repos/{REPOS[name]}/releases?per_page=100']))
    return select_latest(name,[r for page in pages for r in page])


def select_latest(name,releases):
    found=[]
    for release in releases:
        if not stable(release):continue
        try:rank=tag_value(name,release.get('tag_name'))
        except (ValueError,TypeError):continue
        found.append((rank,release['tag_name']))
    require(found,f'no canonical stable release for {name}')
    return max(found)[1]


def release_identity(name,tag):
    tag_value(name,tag)
    repo=REPOS[name]; release=api(f'repos/{repo}/releases/tags/{tag}')
    require(stable(release) and release['tag_name']==tag,'draft, prerelease or unpublished release refused')
    commit=tag_commit(repo,tag)
    assets=release.get('assets',[]);require(1<=len(assets)<=12,'unexpected release asset count')
    seen=set();identity=[]
    for a in assets:
        filename=a.get('name','');digest=a.get('digest','')
        require(SAFE.fullmatch(filename) and filename not in seen and 'TEST-ONLY' not in filename
                and a.get('state')=='uploaded' and type(a.get('size')) is int and 0<a['size']<=MAX_FILE
                and isinstance(digest,str) and digest.startswith('sha256:') and SHA.fullmatch(digest[7:])
                and type(a.get('id')) is int,'invalid release asset identity/digest')
        seen.add(filename)
        identity.append({'name':filename,'sha256':digest[7:],'bytes':a['size'],'id':a['id']})
    require(type(release.get('id')) is int,'invalid stable release id')
    return {'tag':tag,'commit':commit,'release_id':release['id'],'assets':sorted(identity,key=lambda a:a['name'])}


def decision(old,expiry,selected,now,explicit):
    """Compare independently versioned streams; same tag must retain package bytes."""
    if old is None:
        require(explicit,'automatic discovery cannot initialize feed')
        return 'initial'
    changed=False
    for name,release in selected.items():
        rank=tag_value(name,release['tag']); current=old['current'][name]
        previous=tag_value(name,current['tag'])
        require(rank>=previous,'refusing release downgrade')
        if rank>previous:
            changed=True
        else:
            require(release['commit']==current['source_commit'],'stable tag changed commit')
            assets={a['name']:a['sha256'] for a in release['assets']}
            for kind in ('deb','arch'):
                p=current[kind];require(assets.get(p['filename'])==p['sha256'],'published native package differs from signed state')
    if changed:return 'new-release'
    if expiry<=now+REFRESH_BEFORE:return 'expiry-refresh'
    if explicit:return 'manual-refresh'
    return 'unchanged'


def make_plan(work,maker='',cli='',now=None):
    require(bool(maker)==bool(cli),'provide either both exact tags or neither')
    explicit=bool(maker)
    verify_pages_config(api('repos/Palgogo/SIGameMaker/pages'))
    old,previous,expiry=prior(work,allow_initial=explicit)
    selected={}
    for name,requested in [('sigamemaker',maker),('siq-pack',cli)]:
        newest=latest(name)
        if requested:
            tag_value(name,requested);require(newest==requested,'explicit tag is not newest canonical stable release')
        selected[name]=release_identity(name,newest)
    reason=decision(old,expiry,selected,now or dt.datetime.now(dt.timezone.utc),explicit)
    payload={'fingerprint':PIN,'previous':previous,'selected':selected}
    # Digest includes exact state and signed APT Release bytes, tag commits,
    # asset identity and digests, but not elapsed time/reason.
    digest=hashlib.sha256(json.dumps(payload,sort_keys=True,separators=(',',':')).encode()).hexdigest()
    return payload,digest,reason,expiry


def verify_release_index(work,release):
    lines=release.read_text().splitlines()
    require(lines.count('SHA256:')==1,'missing or duplicate APT SHA256 section')
    hashes={}
    for line in lines[lines.index('SHA256:')+1:]:
        if not line.startswith(' '):break
        fields=line.split()
        require(len(fields)==3 and SHA.fullmatch(fields[0]) and fields[1].isdigit() and fields[2] not in hashes,'bad APT index hash')
        hashes[fields[2]]=(fields[0],int(fields[1]))
    paths=['main/binary-amd64/Packages','main/binary-amd64/Packages.gz']
    for i,relative in enumerate(paths):
        require(relative in hashes,'APT Packages index not signed')
        digest,size=hashes[relative];require(0<size<=16*1024*1024,'oversized APT Packages index')
        target=need(APT+relative,work/f'idx-{i}',size)
        require(target.stat().st_size==size and sha(target)==digest,'APT index digest mismatch')
        byhash=need(APT+'main/binary-amd64/by-hash/SHA256/'+digest,work/f'byhash-{i}',size)
        require(sha(byhash)==digest,'APT by-hash digest mismatch')
    expected=(work/'idx-0').read_bytes()
    with gzip.open(work/'idx-1','rb') as zipped:
        require(zipped.read(len(expected)+1)==expected,'APT index compression mismatch')


def verify_live(work,expected_state,expected_release,expected_db):
    keyring=import_key(work)
    statepath=need('palgogo/feed-state.json',work/'state.json')
    verify_signed(keyring,statepath,need('palgogo/feed-state.json.sig',work/'state.sig'))
    require(sha(statepath)==expected_state,'deployed feed state differs from approved snapshot')
    state=read_state(statepath)
    release=need(APT+'Release',work/'Release')
    verify_signed(keyring,release,need(APT+'Release.gpg',work/'Release.gpg'))
    require(sha(release)==expected_release,'deployed APT Release differs from approved snapshot')
    require(read_expiry(release)>dt.datetime.now(dt.timezone.utc)+REFRESH_BEFORE,'unexpectedly stale deployed APT index')
    inrelease=need(APT+'InRelease',work/'InRelease')
    # A clear-signed file carries the same metadata and must validate as well.
    require(inrelease.read_bytes().endswith(b'-----END PGP SIGNATURE-----\n'),'unexpected trailing APT InRelease data')
    result=gpg_public(keyring,'--status-fd','2','--decrypt',str(inrelease))
    require(valid_signature(result) and result.stdout==release.read_bytes(),'bad APT InRelease signature/content')
    verify_release_index(work,release)
    for name in ('palgogo.db','palgogo.files'):
        path=need(ARCH+name,work/name,16*1024*1024)
        verify_signed(keyring,path,need(ARCH+name+'.sig',work/(name+'.sig')))
        if name=='palgogo.db':require(sha(path)==expected_db,'deployed Arch database differs from approved snapshot')
    for name in REPOS:
        for record in [state['current'][name],state['retained'][name]]:
            if record is None:continue
            for kind,base in [('deb','palgogo/apt/pool/main/'+name+'/'),('arch',ARCH)]:
                package=record[kind]
                filename=package['filename'];target=need(base+filename,work/filename,MAX_FILE)
                require(sha(target)==package['sha256'],'deployed native package hash mismatch')
                if kind=='arch':
                    verify_signed(keyring,target,need(base+filename+'.sig',work/(filename+'.sig')))
                target.unlink()
    print('Verified live production state, APT and Arch indices, native package hashes and Arch signatures.')


def output(name,value):
    if path:=os.environ.get('GITHUB_OUTPUT'):
        with open(path,'a') as f:f.write(f'{name}={value}\n')


def summary(text):
    print(text)
    if path:=os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(path,'a') as f:f.write(text+'\n')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest='command',required=True)
    discover=sub.add_parser('discover');discover.add_argument('--maker-tag',default='');discover.add_argument('--cli-tag',default='');discover.add_argument('--expect-plan')
    verify=sub.add_parser('verify');verify.add_argument('--state',required=True);verify.add_argument('--release',required=True);verify.add_argument('--db',required=True)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as td:
        root=Path(td);keyring=root/'gnupg';keyring.mkdir(mode=0o700);os.environ['GNUPGHOME']=str(keyring)
        try:
            if args.command=='discover':
                plan,digest,reason,expiry=make_plan(root,args.maker_tag,args.cli_tag)
                if args.expect_plan:
                    require(SHA.fullmatch(args.expect_plan) and digest==args.expect_plan,'approval plan changed; retry discovery')
                else:
                    output('publish','false' if reason=='unchanged' else 'true')
                    output('run_tests','false' if reason=='unchanged' else 'true')
                    output('maker_tag',plan['selected']['sigamemaker']['tag']);output('cli_tag',plan['selected']['siq-pack']['tag']);output('plan_digest',digest)
                    summary(f'### Production reconciliation: {reason}\n\nAPT validity: {expiry or "initial bootstrap"}\n\nPlan SHA-256: `{digest}`\n\n'+'\n'.join(f'- {name}: `{r["tag"]}`, commit `{r["commit"]}`, release ID {r["release_id"]}' for name,r in plan['selected'].items())+'\n\n<details><summary>Exact snapshot evidence</summary>\n\n```json\n'+json.dumps(plan,indent=2,sort_keys=True)+'\n```\n</details>')
            else:
                require(all(SHA.fullmatch(x) for x in (args.state,args.release,args.db)),'invalid expected deployed digest')
                # GitHub Pages CDN can briefly serve the previous snapshot.
                for attempt in range(3):
                    work=root/f'verify-{attempt}';work.mkdir()
                    try:
                        verify_live(work,args.state,args.release,args.db);break
                    except (ValueError,urllib.error.URLError,sp.CalledProcessError) as error:
                        if attempt==2:raise
                        print(f'Live verification attempt {attempt+1} failed: {error}; retrying')
                        time.sleep(20)
        finally:
            sp.run(['gpgconf','--kill','gpg-agent'],capture_output=True,check=False)


if __name__=='__main__':main()
