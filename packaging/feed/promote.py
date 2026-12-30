#!/usr/bin/env python3
"""Protected, explicit promotion of published stable releases; no release creation."""
import argparse, json, os, re, subprocess as sp, tempfile, urllib.error, urllib.request
from pathlib import Path
from feed import REPOS, FPR, SHA, COMMIT, SAFE, MAX_FILE, require, tag_value, validate, gpg_verify, load_json, assemble, sha, previous_selection
HOST='packages.palgogo.com'
SITE='https://'+HOST+'/'


def api(path):return json.loads(sp.check_output(['gh','api',path]))


def stable(info):return info.get('draft') is False and info.get('prerelease') is False and bool(info.get('published_at'))


def tag_commit(repo,tag):
    obj=api(f'repos/{repo}/git/ref/tags/{tag}')['object']
    for _ in range(8):
        require(COMMIT.fullmatch(obj.get('sha','')),'invalid tag object SHA')
        if obj['type']=='commit':return obj['sha']
        require(obj['type']=='tag','release tag does not resolve to a commit')
        obj=api(f'repos/{repo}/git/tags/{obj["sha"]}')['object']
    raise ValueError('annotated tag chain too deep')


def newest(name,tag):
    repo=REPOS[name];wanted=tag_value(name,tag)
    pages=json.loads(sp.check_output(['gh','api','--paginate','--slurp',f'repos/{repo}/releases?per_page=100']))
    found=[]
    for page in pages:
        for release in page:
            if stable(release):
                try:rank=tag_value(name,release['tag_name'])
                except ValueError:continue # unrelated release stream
                found.append(rank)
    require(found and wanted==max(found),'production promotion must select the newest canonical stable published tag')


def fetch_release(name,tag,directory,check_latest=False):
    repo=REPOS[name];tag_value(name,tag)
    if check_latest:newest(name,tag)
    release=api(f'repos/{repo}/releases/tags/{tag}')
    require(stable(release) and release['tag_name']==tag,'draft, prerelease or unpublished release refused')
    commit=tag_commit(repo,tag)
    assets=release.get('assets',[]);require(1<=len(assets)<=12,'unexpected release asset count')
    names=set()
    for asset in assets:
        name_asset=asset.get('name','')
        require(SAFE.fullmatch(name_asset) and name_asset not in names and 'TEST-ONLY' not in name_asset and asset.get('state')=='uploaded' and 0<asset.get('size',0)<=MAX_FILE,'invalid release asset name/state/size')
        names.add(name_asset)
    directory.mkdir()
    sp.run(['gh','release','download',tag,'--repo',repo,'--dir',str(directory)],check=True)
    require({p.name for p in directory.iterdir()}==names,'downloaded release assets differ from API')
    for asset in assets:
        path=directory/asset['name'];require(path.stat().st_size==asset['size'],'release asset size mismatch')
        digest=asset.get('digest')
        if digest:require(digest=='sha256:'+sha(path),'release API asset digest mismatch')
    record=validate(directory,name,'release',commit,tag)
    # Detect a tag or publication-state change while downloading/signing.
    again=api(f'repos/{repo}/releases/tags/{tag}')
    asset_identity=lambda obj: sorted((a['id'],a['name'],a.get('digest'),a['size'],a['state']) for a in obj['assets'])
    require(tag_commit(repo,tag)==commit and stable(again) and again['tag_name']==tag and again['id']==release['id'] and asset_identity(again)==asset_identity(release),'release/tag/assets changed during promotion')
    return record


def verify_pages_config(info):
    require(info.get('cname')==HOST and info.get('build_type')=='workflow' and info.get('https_enforced') is True and info.get('public') is True and info.get('html_url','').rstrip('/')==SITE.rstrip('/'),
            'refusing promotion: dedicated public Pages custom domain/workflow/enforced HTTPS not configured')


class FixedRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        # The dedicated domain is canonical. Never follow an inherited blog,
        # protocol downgrade, or even a same-host unexpected redirect.
        require(False,'refusing unexpected redirect from the dedicated Pages domain')


def fetch_site(relative,destination,limit=1024*1024):
    require(relative in ('','palgogo/feed-state.json','palgogo/feed-state.json.sig'),'unexpected Pages state URL')
    req=urllib.request.Request(SITE+relative,headers={'Cache-Control':'no-cache','Pragma':'no-cache'})
    try:
        with urllib.request.build_opener(FixedRedirect()).open(req,timeout=30) as response:
            data=response.read(limit+1);require(len(data)<=limit,'Pages state too large');destination.write_bytes(data);return True
    except urllib.error.HTTPError as error:
        if error.code==404:return False
        raise


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--maker-tag',required=True);p.add_argument('--cli-tag',required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--fingerprint',required=True);p.add_argument('--expect-plan',required=True);args=p.parse_args()
    require(os.environ.get('PACKAGE_FEED_SITE')==SITE+'palgogo','protected environment must explicitly confirm new project Pages site')
    require(FPR.fullmatch(args.fingerprint),'invalid signing fingerprint')
    # Compare against the exact read-only discovery evidence the owner approved.
    from reconcile import PIN, make_plan, release_identity
    require(args.fingerprint==PIN and SHA.fullmatch(args.expect_plan),'invalid approved production plan or fingerprint')
    verify_pages_config(api('repos/Palgogo/SIGameMaker/pages'))
    with tempfile.TemporaryDirectory() as td:
        work=Path(td)
        planwork=work/'plan';planwork.mkdir()
        plan,digest,_,_=make_plan(planwork,args.maker_tag,args.cli_tag)
        require(digest==args.expect_plan,'approval plan changed before production signing')
        previous=work/'feed-state.json';sig=previous.with_suffix('.json.sig')
        has_state=fetch_site('palgogo/feed-state.json',previous);has_sig=fetch_site('palgogo/feed-state.json.sig',sig)
        require(has_state==has_sig,'previous state/signature missing asymmetrically')
        require(has_state==(plan['previous'] is not None) and (not has_state or sha(previous)==plan['previous']['state']),
                'previous state changed after approval plan check')
        pinned=os.environ.get('PACKAGE_FEED_EXPECT_PREVIOUS','')
        if has_state:
            require(not pinned or (SHA.fullmatch(pinned) and sha(previous)==pinned),'previous state digest does not match optional protected pin')
            gpg_verify(previous,sig,args.fingerprint);old=load_json(previous)
            require(old.get('schema_version')==1 and old.get('mode')=='release' and old.get('fingerprint')==args.fingerprint,'invalid prior published state')
        else:
            require(os.environ.get('PACKAGE_FEED_ALLOW_INITIAL')=='1' and not pinned,'first publication needs explicit protected bootstrap approval')
            require(not fetch_site('',work/'existing-root.html'),'project Pages already has content: refusing to overwrite an unrelated site')
            old=None
        inputs={};retained={}
        for name,tag in [('sigamemaker',args.maker_tag),('siq-pack',args.cli_tag)]:
            directory=work/(name+'-current');current=fetch_release(name,tag,directory,True)
            require(release_identity(name,tag)==plan['selected'][name],'release changed after approval')
            expected_assets={a['name']:a['sha256'] for a in plan['selected'][name]['assets']}
            require({p.name:sha(p) for p in directory.iterdir()}==expected_assets,'downloaded release differs from approved plan')
            inputs[name]=(directory,current['source_commit'],tag)
            if old:
                prior=previous_selection(current,old['current'][name],old['retained'][name])
                if prior:
                    directory=work/(name+'-previous');retrieved=fetch_release(name,prior['tag'],directory)
                    require(prior==retrieved,'retained published release differs from previous signed state')
                    retained[name]=directory
        assemble(args.output,'release',args.fingerprint,inputs,previous if old else None,retained)
        # Never reuse the previous state snapshot if another deployment advanced.
        check=work/'state-recheck.json'
        still=fetch_site('palgogo/feed-state.json',check)
        require(still==has_state and (not still or sha(check)==sha(previous)),'feed state changed while preparing; promote again')
        verify_pages_config(api('repos/Palgogo/SIGameMaker/pages'))
        newest('sigamemaker',args.maker_tag);newest('siq-pack',args.cli_tag)
        recheck=work/'plan-recheck';recheck.mkdir()
        _,digest,_,_=make_plan(recheck,args.maker_tag,args.cli_tag)
        require(digest==args.expect_plan,'approval plan changed during signing; do not deploy')

if __name__=='__main__':main()
