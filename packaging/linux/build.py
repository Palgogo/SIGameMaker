#!/usr/bin/env python3
"""Build a self-contained Linux x86_64 portable tar, .deb and Arch native package.

All source inputs are selected from one git commit, never from untracked files.
The Node.js binary is a separately pinned official upstream distribution.
"""
import argparse
import datetime as dt
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess as sp
import tarfile
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
NAME = "sigamemaker"
TAG_RE = re.compile(r"v(\d{4}\.\d{2}\.\d{2})\.([1-9][0-9]{0,8})\Z")
SHA_RE = re.compile(r"[0-9a-f]{40}\Z")

def git(*args):
    return sp.check_output(["git", "-C", ROOT, *args], text=True).strip()

def source(commit, path):
    return sp.check_output(["git", "-C", ROOT, "show", f"{commit}:{path}"])

def digest(path):
    with open(path, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def write(path, data, executable=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    path.chmod(0o755 if executable else 0o644)

def tree(root):
    return sorted(root.rglob("*"), key=lambda p:p.relative_to(root).as_posix())

def check_tag_order(tag, existing):
    match = TAG_RE.fullmatch(tag)
    if not match:
        raise ValueError("invalid release tag")
    date, seq = match.groups()
    for other in existing:
        candidate = TAG_RE.fullmatch(other)
        if candidate and candidate[1] == date and int(candidate[2]) > int(seq):
            raise ValueError("release sequence is below an existing same-day tag")

def version(commit, tag, sequence):
    stamp = int(git("show", "-s", "--format=%ct", commit))
    if tag:
        m = TAG_RE.fullmatch(tag)
        if not m:
            raise ValueError("tag must be vYYYY.MM.DD.N (positive unpadded sequence)")
        date, seq = m.groups()
        dt.date.fromisoformat(date.replace(".", "-"))
        if git("rev-parse", f"refs/tags/{tag}^{{commit}}") != commit:
            raise ValueError("tag does not identify the selected commit")
        check_tag_order(tag, git("tag", "--list", f"v{date}.*").splitlines())
    else:
        date = dt.datetime.fromtimestamp(stamp, dt.timezone.utc).strftime("%Y.%m.%d")
        if not sequence or not re.fullmatch(r"[1-9][0-9]{0,8}", sequence):
            raise ValueError("preview sequence must be positive, not padded")
        seq = sequence
    return stamp, date, int(seq)

def normalize(root, epoch):
    for p in [*tree(root),root]:
        os.utime(p,(epoch,epoch))
        if p.is_dir():
            p.chmod(0o755)

def pack_tar(root, dest, epoch, prefix=""):
    with tarfile.open(dest, "w", format=tarfile.GNU_FORMAT) as tar:
        for path in tree(root):
            name=prefix+path.relative_to(root).as_posix()
            info=tar.gettarinfo(str(path), name)
            info.uid=info.gid=0
            info.uname=info.gname="root"
            info.mtime=epoch
            if info.isreg():
                with path.open("rb") as stream:
                    tar.addfile(info,stream)
            elif info.isdir():
                tar.addfile(info)
            else:
                raise ValueError(f"nonregular packaging input: {name}")

def gzip_file(src,dst):
    with src.open("rb") as source_stream, dst.open("wb") as out:
        with gzip.GzipFile(filename="", fileobj=out,mode="wb",mtime=0,compresslevel=9) as gz:
            shutil.copyfileobj(source_stream,gz)

def runtime_archive(lock, cache):
    cache.mkdir(parents=True,exist_ok=True)
    archive=cache/lock["archive"]
    if not archive.exists():
        with tempfile.NamedTemporaryFile(dir=cache,delete=False) as tmp:
            name=Path(tmp.name)
            try:
                with urllib.request.urlopen(lock["url"],timeout=90) as stream:
                    shutil.copyfileobj(stream,tmp)
                tmp.flush()
                if digest(name)!=lock["sha256"]:
                    raise ValueError("downloaded Node runtime checksum mismatch")
                name.replace(archive)
            finally:
                name.unlink(missing_ok=True)
    if digest(archive)!=lock["sha256"]:
        raise ValueError("cached Node runtime checksum mismatch")
    return archive

def mtree(root, epoch):
    entries=["#mtree"]
    for path in tree(root):
        if path.name in (".MTREE",):
            continue
        name="./"+path.relative_to(root).as_posix()
        if path.is_dir():
            entries.append(f"{name} type=dir uid=0 gid=0 mode=755 time={epoch}.0")
        else:
            mode=path.stat().st_mode & 0o777
            entries.append(f"{name} type=file uid=0 gid=0 mode={mode:o} time={epoch}.0 size={path.stat().st_size} sha256digest={digest(path)}")
    return gzip.compress(("\n".join(entries)+"\n").encode(),mtime=0)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit",default="HEAD")
    versions=parser.add_mutually_exclusive_group(required=True)
    versions.add_argument("--tag")
    versions.add_argument("--sequence")
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--cache",type=Path,required=True)
    args=parser.parse_args()
    commit=git("rev-parse",args.commit+"^{commit}")
    if not SHA_RE.fullmatch(commit):
        raise ValueError("invalid git object")
    epoch,date,seq=version(commit,args.tag,args.sequence)
    lock=json.loads(source(commit,"packaging/linux/runtime.lock.json"))
    archive=runtime_archive(lock,args.cache)
    short=commit[:7]
    display=f"{date}+g{short}"
    pkgbase=f"{date}.{seq}"
    deb_version=f"{pkgbase}+g{short}-1"
    arch_version=f"{pkgbase}.g{short}-1"
    info={"schema":1,"name":NAME,"version":display,"sequence":seq,"debian_version":deb_version,
          "arch_version":arch_version,"source_repository":"https://github.com/Palgogo/SIGameMaker",
          "source_sha":commit,"source_date_epoch":epoch,"tag":args.tag,
          "preview":args.tag is None,"platform":"linux-x86_64","runtime":lock}
    args.output.mkdir(parents=True,exist_ok=False)
    out=args.output.resolve()
    with tempfile.TemporaryDirectory() as temporary:
        temp=Path(temporary)
        root=temp/"stage"
        usr=root/"usr"
        lib=usr/"lib"/NAME
        docs=usr/"share/doc"/NAME
        licenses=usr/"share/licenses"/NAME
        write(usr/"bin"/NAME,source(commit,"packaging/linux/sigamemaker"),True)
        write(usr/"lib/systemd/user/sigamemaker.service",source(commit,"packaging/linux/sigamemaker.service"))
        write(lib/"BUILD.json",(json.dumps(info,indent=2,sort_keys=True)+"\n").encode())
        for path in git("ls-tree","-r","--name-only",commit,"self-hosted/web").splitlines():
            write(lib/"app"/Path(path).relative_to("self-hosted"),source(commit,path))
        for filename in ["server.mjs","workspace-store.mjs","workspace-ops.mjs","workspace-media.mjs","original-archive-store.mjs","package.json"]:
            write(lib/"app"/filename,source(commit,"self-hosted/"+filename))
        write(docs/"README.md",source(commit,"packaging/linux/RELEASE.md"))
        write(docs/"CHANGELOG.md",source(commit,"CHANGELOG.md"))
        write(licenses/"LICENSE",source(commit,"self-hosted/LICENSE"))
        write(docs/"copyright",source(commit,"self-hosted/LICENSE"))
        with tarfile.open(archive,"r:xz") as tar:
            prefix=f"node-v{lock['node_version']}-linux-x64/"
            for name,destination,executable in [
                ("bin/node",lib/"runtime/bin/node",True),
                ("LICENSE",licenses/"Node-LICENSE",False),
                ("LICENSE",docs/"Node-LICENSE",False),
            ]:
                entry=tar.getmember(prefix+name)
                if not entry.isreg():
                    raise ValueError("runtime archive entry not regular")
                write(destination,tar.extractfile(entry).read(),executable)
        normalize(root,epoch)
        portable=out/f"{NAME}-{pkgbase}.g{short}-linux-x86_64.tar.gz"
        pack_tar(usr,temp/"portable.tar",epoch,f"{NAME}-{pkgbase}.g{short}/")
        gzip_file(temp/"portable.tar",portable)
        installed=sum(p.stat().st_size for p in tree(usr) if p.is_file())
        deb=out/f"{NAME}_{deb_version}_amd64.deb"
        control=f"""Package: {NAME}
Version: {deb_version}
Architecture: amd64
Maintainer: SIGameMaker contributors <noreply@github.com>
Installed-Size: {(installed+1023)//1024}
Section: games
Priority: optional
Depends: bash, coreutils, findutils, diffutils, util-linux, libc6 (>= 2.28), libstdc++6, libgcc-s1
Homepage: https://github.com/Palgogo/SIGameMaker
Description: Private local SIGame pack editor
 Bundles a pinned Node.js runtime. No automatic service activation.
"""
        write(root/"DEBIAN/control",control.encode())
        sums="".join(hashlib.md5(p.read_bytes(),usedforsecurity=False).hexdigest()+"  "+p.relative_to(root).as_posix()+"\n"
                     for p in tree(usr) if p.is_file())
        write(root/"DEBIAN/md5sums",sums.encode())
        normalize(root,epoch)
        sp.run(["dpkg-deb","--root-owner-group","-Zxz","-z3","--build",root,deb],check=True,
               env={**os.environ,"SOURCE_DATE_EPOCH":str(epoch)})
        shutil.rmtree(root/"DEBIAN")
        metadata=f"""pkgname = {NAME}
pkgbase = {NAME}
pkgver = {arch_version}
pkgdesc = Private local SIGame pack editor (bundled pinned Node.js)
url = https://github.com/Palgogo/SIGameMaker
builddate = {epoch}
packager = SIGameMaker contributors
size = {installed}
arch = x86_64
license = MIT
depend = bash
depend = coreutils
depend = findutils
depend = diffutils
depend = util-linux
depend = glibc
depend = gcc-libs
"""
        write(root/".PKGINFO",metadata.encode())
        write(root/".MTREE",mtree(root,epoch))
        normalize(root,epoch)
        pack_tar(root,temp/"arch.tar",epoch)
        arch=out/f"{NAME}-{arch_version}-x86_64.pkg.tar.zst"
        sp.run(["zstd","-q","-12","-T1","-o",arch,temp/"arch.tar"],check=True)
        for p in [portable,deb,arch]:
            print(p.name,digest(p))
        manifest={**info,"packages":[{"filename":p.name,"sha256":digest(p),"bytes":p.stat().st_size} for p in [portable,deb,arch]]}
        write(out/"PROVENANCE.json",(json.dumps(manifest,indent=2,sort_keys=True)+"\n").encode())
        write(out/"RELEASE-NOTES.md",source(commit,"CHANGELOG.md"))
        # Include notes in checksum manifest too.
        write(out/"SHA256SUMS","".join(f"{digest(p)}  {p.name}\n" for p in sorted(out.iterdir()) if p.is_file() and p.name!="SHA256SUMS").encode())

if __name__=="__main__":
    main()
