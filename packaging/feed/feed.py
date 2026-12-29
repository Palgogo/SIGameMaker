#!/usr/bin/env python3
"""Build a strict static signed feed from only the two reviewed package streams.

No archive content is executed. CI/test mode accepts reviewed preview artifacts;
release mode accepts only already-published release inputs checked by promote.py.
"""
import argparse, datetime as dt, email.utils, gzip, hashlib, json, os, re, shutil, subprocess as sp, tarfile, tempfile
from pathlib import Path

REPOS={'sigamemaker':'Palgogo/SIGameMaker','siq-pack':'Palgogo/SI'}
PATTERN={'sigamemaker':r'v','siq-pack':r'siq-pack-v'}
ARCH_IMAGE='archlinux:base-devel@sha256:b24d40a3edadc14246e3a45f250e92e4f3b64a2ba56d0ba9af91e22e3f5f9dd8'
MAX_FILE=300*1024*1024; MAX_FEED=750*1024*1024
SAFE=re.compile(r'[A-Za-z0-9][A-Za-z0-9._+\-]{0,180}\Z')
SHA=re.compile(r'[a-f0-9]{64}\Z'); COMMIT=re.compile(r'[a-f0-9]{40}\Z')
FPR=re.compile(r'(?:[A-F0-9]{40}|[A-F0-9]{64})\Z')
class FeedError(ValueError): pass

def require(value,message):
    if not value: raise FeedError(message)

def sha(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

def load_json(path, limit=1024*1024):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size<=limit,f'invalid JSON file {path.name}')
    return json.loads(path.read_text())

def tag_value(name,tag):
    m=re.fullmatch(PATTERN[name]+r'([0-9]{4}\.[0-9]{2}\.[0-9]{2})\.([1-9][0-9]{0,8})',tag or '')
    require(m,f'invalid {name} release tag')
    return dt.date.fromisoformat(m[1].replace('.','-')),int(m[2])

def version_value(value,seq):
    m=re.fullmatch(r'([0-9]{4}\.[0-9]{2}\.[0-9]{2})\+g([a-f0-9]{7})',value or '')
    require(m and type(seq) is int and 1<=seq<=999999999,'invalid display version or sequence')
    return dt.date.fromisoformat(m[1].replace('.','-')),seq,m[2]

def sums(directory,filename):
    path=directory/filename
    require(path.is_file() and not path.is_symlink() and path.stat().st_size<=65536,'invalid checksum manifest')
    result={}
    for line in path.read_text().splitlines():
        match=re.fullmatch(r'([a-f0-9]{64}) [ *](?:\./)?([A-Za-z0-9][A-Za-z0-9._+\-]{0,180})',line)
        require(match and match[2] not in result,'malformed/duplicate/unsafe checksum entry')
        file=directory/match[2]
        require(file.is_file() and not file.is_symlink() and file.stat().st_size<=MAX_FILE,f'missing/oversized/nonregular asset {match[2]}')
        require(sha(file)==match[1],f'checksum mismatch {match[2]}')
        result[match[2]]=match[1]
    return result

def archive_members(path,kind,paths):
    """Stream only requested regular entries; don't extract arbitrary paths."""
    command=['dpkg-deb','--fsys-tarfile',str(path)] if kind=='deb' else ['zstd','-dc',str(path)]
    proc=sp.Popen(command,stdout=sp.PIPE,stderr=sp.PIPE)
    results={}
    try:
        with tarfile.open(fileobj=proc.stdout,mode='r|*') as tar:
            for member in tar:
                name=member.name.removeprefix('./')
                require(not name.startswith('/') and '..' not in Path(name).parts,'unsafe package archive path')
                if name not in paths:continue
                require(member.isfile() and name not in results and member.size<=MAX_FILE,'invalid/duplicate package metadata member')
                stream=tar.extractfile(member)
                if paths[name]=='sha':results[name]=hashlib.file_digest(stream,'sha256').hexdigest()
                else:
                    require(member.size<=1024*1024,'oversized package provenance')
                    results[name]=stream.read()
        require(proc.wait()==0,'package stream decompression failed')
    finally:
        if proc.poll() is None:proc.kill();proc.wait()
        proc.stdout.close();proc.stderr.close()
    require(set(results)==set(paths),'package missing required provenance member')
    return results

def validate(directory,name,mode,commit,tag=None):
    directory=Path(directory).resolve();require(name in REPOS and COMMIT.fullmatch(commit or ''),'invalid package stream/source commit')
    manifest='PROVENANCE.json' if name=='sigamemaker' else 'build-info.json'
    data=load_json(directory/manifest)
    if name=='sigamemaker':
        require(data.get('schema')==1 and data.get('name')==name and data.get('source_repository')=='https://github.com/'+REPOS[name],'unexpected Maker provenance')
        require(data.get('source_sha')==commit and data.get('tag')==tag and data.get('preview')==(mode=='test'),'Maker source/tag/mode mismatch')
    else:
        require(data.get('schema_version')==1 and data.get('source_commit')==commit and data.get('release_tag')==tag,'CLI source/tag mismatch')
        require(data.get('cargo_features')==['pack-cli'] and SHA.fullmatch(data.get('binary_sha256','')),'unexpected CLI build identity')
    require(data.get('platform')=='linux-x86_64','wrong package platform')
    date,seq,short=version_value(data.get('version'),data.get('sequence'))
    require(short==commit[:7],'short hash differs from full source commit')
    if mode=='release':require(tag_value(name,tag)==(date,seq),'release tag/version mismatch')
    else:require(tag is None,'test version cannot be a release tag')
    base=f'{date:%Y.%m.%d}.{seq}'; dv=f'{base}+g{short}-1'; av=f'{base}.g{short}-1'
    require(data.get('debian_version')==dv and data.get('arch_version')==av,'native versions differ from canonical CalVer')
    deb=f'{name}_{dv}_amd64.deb'; arch=f'{name}-{av}-x86_64.pkg.tar.zst'; portable=f'{name}-{base}.g{short}-linux-x86_64.tar.gz'
    expected={deb,arch,portable,manifest,'RELEASE-NOTES.md' if name=='sigamemaker' else 'PKGBUILD'}
    checks=sums(directory,'SHA256SUMS'); extras={'SHA256SUMS'}
    if mode=='test' and name=='siq-pack' and (directory/'ARCH-SHA256SUMS').exists():
        arch_checks=sums(directory,'ARCH-SHA256SUMS');require(set(arch_checks)=={arch} and not set(arch_checks)&set(checks),'invalid split Arch checksums')
        checks.update(arch_checks);extras.add('ARCH-SHA256SUMS')
    require(set(checks)==expected,'unexpected/missing asset in release checksum manifest')
    require({p.name for p in directory.iterdir()}==expected|extras,'unexpected asset or directory')
    if name=='sigamemaker':
        entries=data.get('packages');require(isinstance(entries,list) and len(entries)==3,'Maker package manifest mismatch')
        require({e.get('filename') for e in entries}=={deb,arch,portable},'Maker package names differ')
        for entry in entries:require(entry['sha256']==checks[entry['filename']] and entry['bytes']==(directory/entry['filename']).stat().st_size,'Maker package digest/size mismatch')
    # Actual package headers and internal provenance must agree, not just filenames.
    fields=sp.check_output(['dpkg-deb','-f',str(directory/deb),'Package','Version','Architecture'],text=True)
    parsed=dict(line.split(': ',1) for line in fields.splitlines())
    require(parsed=={'Package':name,'Version':dv,'Architecture':'amd64'},'Debian control identity mismatch')
    inner='usr/lib/sigamemaker/BUILD.json' if name=='sigamemaker' else 'usr/share/doc/siq-pack/build-info.json'
    wanted={inner:'json'}
    if name=='siq-pack':wanted['usr/bin/siq-pack']='sha'
    for kind,filename in [('deb',deb),('arch',arch)]:
        members=archive_members(directory/filename,kind,{**wanted,**({'.PKGINFO':'text'} if kind=='arch' else {})})
        internal=json.loads(members[inner]); external={k:v for k,v in data.items() if k!='packages'}
        require(internal==external,'internal package provenance differs from external manifest')
        if name=='siq-pack':require(members['usr/bin/siq-pack']==data['binary_sha256'],'CLI executable digest mismatch')
        if kind=='arch':
            info=members['.PKGINFO'].decode()
            for key,expected_value in [('pkgname',name),('pkgver',av),('arch','x86_64')]:
                require([line.split(' = ',1)[1] for line in info.splitlines() if line.startswith(key+' = ')]==[expected_value],f'Arch PKGINFO {key} mismatch')
    return {'name':name,'repository':REPOS[name],'tag':tag,'source_commit':commit,'version':data['version'],'sequence':seq,
            'debian_version':dv,'arch_version':av,'deb':{'filename':deb,'sha256':checks[deb]},'arch':{'filename':arch,'sha256':checks[arch]}}

def ordering(record):return version_value(record['version'],record['sequence'])[:2]

def previous_selection(current,prior,retained):
    require(current['name']==prior['name'],'wrong package stream')
    require(ordering(current)>=ordering(prior),'refusing package downgrade')
    if ordering(current)==ordering(prior):
        require(current==prior,'refusing reused version with different commit or asset bytes')
        return retained
    return prior

def gpg_verify(data,sig,fingerprint):
    require(FPR.fullmatch(fingerprint or ''),'invalid primary fingerprint')
    result=sp.run(['gpg','--batch','--status-fd','1','--verify',str(sig),str(data)],capture_output=True,text=True)
    valid=[line.split() for line in result.stdout.splitlines() if line.startswith('[GNUPG:] VALIDSIG ')]
    require(result.returncode==0 and len(valid)==1 and (valid[0][2]==fingerprint or valid[0][-1]==fingerprint),'previous state signature is not from expected primary key')

def gpg_sign(path,out,fingerprint,clear=False,armor=False):
    cmd=['gpg','--batch','--yes','--pinentry-mode','loopback','--digest-algo','SHA256','--local-user',fingerprint,'--output',str(out)]
    if armor:cmd.append('--armor')
    cmd+=['--passphrase-fd','0','--clearsign' if clear else '--detach-sign',str(path)]
    sp.run(cmd,input=os.environ.get('PACKAGE_FEED_SIGNING_PASSPHRASE','')+'\n',text=True,check=True)

def verify_key(fingerprint):
    require(FPR.fullmatch(fingerprint or ''),'invalid expected primary fingerprint')
    result=sp.check_output(['gpg','--batch','--with-colons','--list-keys'],text=True)
    primaries=[]; pending=False
    for line in result.splitlines():
        parts=line.split(':')
        if parts[0]=='pub':pending=True
        if pending and parts[0]=='fpr':primaries.append(parts[9]);pending=False
    require(primaries==[fingerprint],'isolated keyring must contain only the expected primary key')

def assemble(output,mode,fingerprint,inputs,previous=None,retained_inputs=None):
    output=Path(output).resolve();require(not output.exists(),'refusing existing output directory')
    verify_key(fingerprint)
    current={name:validate(inputs[name][0],name,mode,inputs[name][1],inputs[name][2]) for name in REPOS}
    retained={name:None for name in REPOS}
    if previous:
        oldpath=Path(previous);gpg_verify(oldpath,oldpath.with_suffix(oldpath.suffix+'.sig'),fingerprint)
        old=load_json(oldpath)
        require(old.get('schema_version')==1 and old.get('mode')==mode and old.get('fingerprint')==fingerprint and set(old.get('current',{}))==set(REPOS) and set(old.get('retained',{}))==set(REPOS),'invalid signed previous feed state')
        for name in REPOS:
            prior=previous_selection(current[name],old['current'][name],old['retained'][name]);retained[name]=prior
            if prior:
                require(retained_inputs and retained_inputs.get(name),f'missing retained {name} release assets')
                recovered=validate(retained_inputs[name],name,mode,prior['source_commit'],prior['tag'])
                require(recovered==prior and ordering(prior)<ordering(current[name]),'retained assets differ from signed state')
    output.mkdir(parents=True)
    apt=output/'apt';arch=output/'arch'/'x86_64';arch.mkdir(parents=True)
    for name in REPOS:
        versions=[(inputs[name][0],current[name])]
        if retained[name]:versions.append((retained_inputs[name],retained[name]))
        for directory,record in versions:
            pool=apt/'pool'/'main'/name;pool.mkdir(parents=True,exist_ok=True)
            for key,parent in [('deb',pool),('arch',arch)]:
                target=parent/record[key]['filename'];require(not target.exists(),'duplicate destination filename')
                shutil.copyfile(Path(directory)/target.name,target)
                if key=='arch':gpg_sign(target,target.with_suffix(target.suffix+'.sig'),fingerprint)
    idx=apt/'dists'/'stable'/'main'/'binary-amd64';idx.mkdir(parents=True)
    packages=sp.check_output(['apt-ftparchive','packages','pool'],cwd=apt)
    (idx/'Packages').write_bytes(packages);(idx/'Packages.gz').write_bytes(gzip.compress(packages,mtime=0))
    byhash=idx/'by-hash'/'SHA256';byhash.mkdir(parents=True)
    for name in ['Packages','Packages.gz']:shutil.copyfile(idx/name,byhash/sha(idx/name))
    release=apt/'dists'/'stable'/'Release'
    settings={'Origin':'Palgogo','Label':'Palgogo','Suite':'stable','Codename':'stable','Architectures':'amd64','Components':'main','Description':'Palgogo signed Linux package feed'}
    opts=[x for k,v in settings.items() for x in ('-o',f'APT::FTPArchive::Release::{k}={v}')]
    raw=sp.check_output(['apt-ftparchive',*opts,'release','dists/stable'],cwd=apt)
    until=email.utils.format_datetime(dt.datetime.now(dt.timezone.utc)+dt.timedelta(days=30),usegmt=True)
    release.write_bytes(f'Acquire-By-Hash: yes\nValid-Until: {until}\n'.encode()+raw)
    gpg_sign(release,release.with_name('InRelease'),fingerprint,clear=True)
    gpg_sign(release,release.with_name('Release.gpg'),fingerprint,armor=True)
    names=[current[name]['arch']['filename'] for name in REPOS]
    command=['repo-add','palgogo.db.tar.gz',*names]
    if os.environ.get('FEED_ARCH_DOCKER')=='1':
        command=['docker','run','--rm','--platform','linux/amd64','--user',f'{os.getuid()}:{os.getgid()}','-v',f'{arch}:/repo','-w','/repo',ARCH_IMAGE,*command]
    sp.run(command,cwd=arch,check=True)
    for name in ['palgogo.db','palgogo.files']:
        target=arch/name
        require(target.is_symlink() or target.is_file(),'repo-add missing database')
        if target.is_symlink():
            source=target.resolve();require(source.parent==arch and source.is_file(),'repo-add created unsafe symlink')
            data=source.read_bytes();target.unlink();target.write_bytes(data);source.unlink()
        gpg_sign(target,target.with_suffix(target.suffix+'.sig'),fingerprint)
    state={'schema_version':1,'mode':mode,'fingerprint':fingerprint,'current':current,'retained':retained}
    statepath=output/'feed-state.json';statepath.write_text(json.dumps(state,sort_keys=True,indent=2)+'\n')
    gpg_sign(statepath,statepath.with_suffix('.json.sig'),fingerprint)
    (output/'key.asc').write_bytes(sp.check_output(['gpg','--batch','--armor','--export',fingerprint]))
    (output/'fingerprint.txt').write_text(fingerprint+'\n')
    (output/'index.html').write_text('<!doctype html><meta charset="utf-8"><title>Palgogo package feed</title><p>Signed package feed. Verify key fingerprint independently.</p>\n')
    require(not any(p.is_symlink() for p in output.rglob('*')),'Pages artifact cannot contain symlinks')
    require(sum(p.stat().st_size for p in output.rglob('*') if p.is_file())<=MAX_FEED,'feed exceeds 750 MiB retention budget')
    print('Signed feed built:',{name:current[name]['version'] for name in REPOS})
    return state

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--mode',choices=['test','release'],required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--fingerprint',required=True)
    for prefix in ['maker','cli']:
        p.add_argument('--'+prefix,type=Path,required=True);p.add_argument('--'+prefix+'-sha',required=True);p.add_argument('--'+prefix+'-tag');p.add_argument('--retained-'+prefix,type=Path)
    p.add_argument('--previous-state',type=Path);args=p.parse_args()
    assemble(args.output,args.mode,args.fingerprint,{'sigamemaker':(args.maker,args.maker_sha,args.maker_tag),'siq-pack':(args.cli,args.cli_sha,args.cli_tag)},args.previous_state,{'sigamemaker':args.retained_maker,'siq-pack':args.retained_cli})
