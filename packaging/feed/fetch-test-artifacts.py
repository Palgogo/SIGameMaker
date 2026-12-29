#!/usr/bin/env python3
"""Read exact trusted CI artifact locks; unavailable token => explicit rebuild.

Digest/provenance mismatch is a hard failure, never a fallback.
"""
import argparse, json, shutil, stat, subprocess as sp, tempfile, zipfile
from pathlib import Path
from feed import REPOS, SAFE, require, sha, validate
p=argparse.ArgumentParser(description=__doc__);p.add_argument('version',choices=['v1','v2']);p.add_argument('name',choices=REPOS);p.add_argument('out',type=Path);args=p.parse_args()
lock=json.load(open(Path(__file__).with_name('test-sources.json')))[args.version][args.name]
require(not args.out.exists(),'refusing existing test output')
with tempfile.TemporaryDirectory() as td:
    temp=Path(td);combined=temp/'combined';combined.mkdir()
    for spec in lock['artifacts']:
        endpoint=f'repos/{REPOS[args.name]}/actions/artifacts/{spec["id"]}'
        meta=sp.run(['gh','api',endpoint],capture_output=True,text=True)
        if meta.returncode:
            print('Exact artifact unavailable through this read-only CI token; rebuild reviewed source instead.')
            raise SystemExit(4)
        info=json.loads(meta.stdout)
        require(info['id']==spec['id'] and not info['expired'] and info['workflow_run']['id']==lock['run'] and info['workflow_run']['head_sha']==lock['commit'] and info['digest']=='sha256:'+spec['sha256'] and 'TEST-ONLY' not in info['name'],'artifact provenance differs from pinned test lock')
        path=temp/f'{spec["id"]}.zip'
        with path.open('wb') as out:download=sp.run(['gh','api',endpoint+'/zip'],stdout=out,stderr=sp.PIPE)
        if download.returncode:
            print('Exact artifact bytes unavailable through this read-only CI token; rebuild reviewed source instead.')
            raise SystemExit(4)
        require(sha(path)==spec['sha256'],'exact artifact ZIP digest mismatch')
        with zipfile.ZipFile(path) as archive:
            files=archive.infolist();require(1<=len(files)<=12 and sum(x.file_size for x in files)<=400*1024*1024,'unsafe test artifact size/count')
            for item in files:
                require(SAFE.fullmatch(item.filename) and not item.is_dir() and not stat.S_ISLNK(item.external_attr>>16),'unsafe artifact ZIP entry')
                target=combined/item.filename;require(not target.exists(),'duplicate artifact ZIP entry')
                with archive.open(item) as source,target.open('wb') as dest:shutil.copyfileobj(source,dest)
    record=validate(combined,args.name,'test',lock['commit'])
    require(record['sequence']==lock['sequence'],'artifact preview sequence mismatch')
    shutil.copytree(combined,args.out)
    print('Exact reviewed CI artifact downloaded and validated:',args.name,record['version'])
