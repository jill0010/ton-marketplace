#!/usr/bin/env python3
"""Stage A control. Offline verification functions and explicitly invoked isolated qualification helpers."""
import hashlib, json, stat, sys, zipfile
from pathlib import Path, PurePosixPath
SHA='9edb63c38b287c5374df7ae2564b872c61cf09bd40e1974f061010b059217885'
TREE='21b8568cdadf395d737710c8e0e98d7746c75c07'
MANIFEST='a6fa3bd6f3320c6ddccb70796b6808ae38cc6068e172d85278c24e68dd865ba0'
def digest(b): return hashlib.sha256(b).hexdigest()
def require(p, reason):
    if not p: raise ValueError(reason)
def examine(z, entries):
    names=z.namelist()
    require(len(names)==len(set(names))==18 and set(names)==set(entries),'exact archive entries')
    require(sum(x.file_size for x in z.infolist())<=1_000_000,'uncompressed limit')
    for i in z.infolist():
        p=PurePosixPath(i.filename)
        require(not p.is_absolute() and '..' not in p.parts and '\\' not in i.filename and not i.is_dir(),'unsafe path')
        kind=stat.S_IFMT(i.external_attr>>16)
        require(kind in (0,stat.S_IFREG) and not i.flag_bits&1,'nonregular or encrypted')
        require(i.file_size==entries[i.filename]['size'],'size mismatch')
        require(digest(z.read(i))==entries[i.filename]['sha256'],'entry digest mismatch')
    lines=z.read('SHA256SUMS').decode().splitlines()
    require(len(lines)==17,'checksum count')
    parsed=dict((p,h) for h,p in (x.split('  ',1) for x in lines))
    require(parsed=={p:v['sha256'] for p,v in entries.items() if p!='SHA256SUMS'},'checksum manifest')
    m=json.loads(z.read('reconstruction.json'))
    require(m['final_tree']==TREE and m['final_records']==2127 and len(m['patches'])==12,'frozen identity')
    f=z.read('final-tree.tsv')
    require(digest(f)==MANIFEST and len(f.splitlines())==2127,'tree manifest identity')
    return {'entries':len(names),'patches':len(m['patches']),'tree_records':len(f.splitlines()),'uncompressed_bytes':sum(i.file_size for i in z.infolist())}
def verify(p, contract):
    require(p.stat().st_size==295249,'archive size mismatch')
    require(digest(p.read_bytes())==SHA==contract['pack_sha256'],'archive SHA256 mismatch')
    with zipfile.ZipFile(p) as z:
        return examine(z,contract['entries'])

# Exact one-use batch contract; no embedded self-referential Git hash.
import os, re, subprocess, urllib.parse
import edge_07_runtime as trial07
BATCH='W08-159-R4-STAGE-A-20270101-14'
PARENT='aa143dcba1658d30a3a5cf1a24e49f3554777db5'
PARENT_TREE='c944e510442d5f4a6fd26238c660ee7509d27d3c'
BRANCH='refs/heads/work/w08-release-verify-408319be'
MARKER='.github/w08-validation/dependency-qualified-run.json'
BASE='.github/w08-validation/'
PATHS={
    MARKER,
    '.github/workflows/w08-source-dependency-qualification.yml',
    BASE+'source/Freegment-W08-159-R4-Source-Only-REVIEW-ONLY-20261230.zip',
    BASE+'verify_frozen_pack.py',
    BASE+'source-binding.json',
    BASE+'edge-graph-qualification.UNVERIFIED.REVIEW-ONLY.lock.json',
}
ADDED={BASE+'edge-07-deno.json',BASE+'edge-07-fixtures.mjs',BASE+'edge-07-package.json',BASE+'edge-07-policy.json',BASE+'edge-07-trial.lock.json',BASE+'edge_07_runtime.py'}
PATHS |= ADDED
PACKAGE_HOSTS={'registry.npmjs.org','jsr.io'}
def git(repo,*args):
    return subprocess.check_output(['git','-C',str(repo),*args],text=True).strip()
def bind_event(repo, event, environ):
    require(environ.get('GITHUB_REPOSITORY')=='jill0010/ton-marketplace','repo')
    require(environ.get('GITHUB_REF')==BRANCH and environ.get('GITHUB_EVENT_NAME')=='push','event/ref')
    require(environ.get('GITHUB_RUN_ATTEMPT')=='1','single first attempt')
    head=git(repo,'rev-parse','HEAD')
    require(event.get('before')==PARENT and event.get('after')==head==environ.get('GITHUB_SHA'),'before/after SHA')
    require(event.get('ref')==BRANCH and event.get('forced') is False and event.get('deleted') is False and event.get('created') is False,'non-force push')
    require(git(repo,'rev-list','--parents','-n','1','HEAD').split()==[head,PARENT],'one exact parent')
    require(git(repo,'rev-parse',PARENT+'^{tree}')==PARENT_TREE,'parent tree')
    raw=git(repo,'diff-tree','--no-commit-id','-r','--name-status',PARENT,head)
    changed={MARKER,BASE+'verify_frozen_pack.py',BASE+'source-binding.json','.github/workflows/w08-source-dependency-qualification.yml',BASE+'edge-07-policy.json',BASE+'edge_07_runtime.py'}
    expected_changes={'M\t'+p for p in changed}
    require(set(raw.splitlines())==expected_changes and len(raw.splitlines())==len(expected_changes),'exact batch 14 modifications; unchanged source ZIP, trial lock, fixtures and dependency graph')
    marker=json.loads((repo/MARKER).read_text())
    require(marker.get('batch')==BATCH and marker.get('parent')==PARENT and marker.get('candidate_tree')==TREE,'marker identity')
    require(marker.get('operation')=='single-stage-a-edge-compatibility-trial-14' and set(marker.get('files',{}))==PATHS-{MARKER},'marker scope')
    for p in PATHS:
        f=repo/p
        row=git(repo,'ls-tree','HEAD','--',p)
        require(row.startswith('100644 blob ') and row.endswith('\t'+p),'ordinary tracked blob')
        require(f.is_file() and not f.is_symlink(),'ordinary local path')
        body=f.read_bytes()
        blob=hashlib.sha1(b'blob '+str(len(body)).encode()+b'\0'+body).hexdigest()
        require(row.split()[2]==blob,'checkout byte binding')
        if p!=MARKER:
            require(marker['files'][p]=={'sha256':digest(body),'bytes':len(body),'git_blob':blob},'bound marker payload')
    require(git(repo,'status','--porcelain')=='','clean event checkout')
    print(json.dumps({'stage':'event_binding','batch':BATCH,'head':head,'parent':PARENT,'tree':git(repo,'rev-parse','HEAD^{tree}'),'paths':len(PATHS),'marker_sha256':digest((repo/MARKER).read_bytes())},sort_keys=True))

def clean_source(src, manifest):
    """Check real filesystem against frozen paths, mode and Git blob IDs."""
    require(src.is_dir() and not src.is_symlink(),'source root')
    rows={}
    for line in manifest.read_text().splitlines():
        meta,p=line.split('\t',1)
        mode,typ,blob=meta.split()
        require(typ=='blob' and mode in ('100644','100755'),'regular source only')
        require(p not in rows and not PurePosixPath(p).is_absolute() and '..' not in PurePosixPath(p).parts,'source path')
        rows[p]=(mode,blob)
    files={}
    for root,dirs,names in os.walk(src,followlinks=False):
        for name in dirs:
            d=Path(root)/name
            require(not d.is_symlink() and name not in ('node_modules','.git','dist'),'untrusted generated dir')
        for name in names:
            f=Path(root)/name;p=f.relative_to(src).as_posix()
            require(f.is_file() and not f.is_symlink() and p in rows,'unknown or nonregular source file')
            b=f.read_bytes()
            files[p]=('100755' if f.stat().st_mode&0o111 else '100644',hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest())
    require(files==rows,'materialized filesystem manifest')
    return len(files)

def lock_bytes(root,binding):
    for p,ident in binding['lock_identity'].items():
        require(digest((root/p).read_bytes())==ident['sha256'],'original lock/config drift: '+p)

def edge_list(q,binding):
    paths=sorted(p.relative_to(q).as_posix() for p in (q/'supabase/functions').glob('*/index.ts') if p.is_file())
    expect=binding['stage_a']['edge_entrypoints']
    require(paths==expect and len(paths)==61,'exact Edge entries')
    require(digest(('\n'.join(paths)+'\n').encode())==binding['stage_a']['edge_entrypoints_sha256'],'Edge entry digest')
    return paths

def safe_url(url,hosts):
    u=urllib.parse.urlsplit(url)
    require(u.scheme=='https' and u.hostname in hosts and u.port in (None,443) and not u.username and not u.password,'unapproved HTTPS origin')
    return u
def fetch_https(url, dest, permitted, limit):
    """Trusted fixed URL fetch; no env credentials, arbitrary mirror or unapproved redirect."""
    import urllib.request, ssl
    class BoundedRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,req,fp,code,msg,headers,newurl):
            safe_url(newurl,permitted)
            return super().redirect_request(req,fp,code,msg,headers,newurl)
    safe_url(url,permitted)
    op=urllib.request.build_opener(urllib.request.ProxyHandler({}),BoundedRedirect(),urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    n=0
    with op.open(urllib.request.Request(url,headers={'User-Agent':'Freegment-W08-stage-a-qualification'}),timeout=45) as r,dest.open('xb') as f:
        safe_url(r.geturl(),permitted)
        while True:
            c=r.read(65536)
            if not c:break
            n+=len(c);require(n<=limit,'download byte limit')
            f.write(c)
    return n

def acquire_tools(root, contract):
    # Controller fetches only these fixed official paths, with TLS and checksum verification.
    v=contract['stage_a'];root.mkdir(mode=0o700)
    nv=v['node_version'];dv=v['deno_version']
    require(nv=='22.23.4' and dv=='2.9.9','fixed tool versions')
    node_name=f'node-v{nv}-linux-x64.tar.xz'
    prefix=f'https://nodejs.org/dist/v{nv}/'
    sums=root/'SHASUMS256.txt';tar=root/node_name
    fetch_https(prefix+'SHASUMS256.txt',sums,{'nodejs.org'},100_000)
    match=[x.split()[0] for x in sums.read_text().splitlines() if len(x.split())==2 and x.split()[1].lstrip('*')==node_name]
    require(len(match)==1 and re.fullmatch('[a-f0-9]{64}',match[0]),'official Node checksum record')
    fetch_https(prefix+node_name,tar,{'nodejs.org'},80_000_000)
    require(digest(tar.read_bytes())==match[0],'Node archive digest')
    subprocess.run(['tar','--no-same-owner','--no-same-permissions','-xJf',str(tar),'-C',str(root)],check=True)
    deno_zip=root/'deno.zip'
    size=fetch_https(f'https://github.com/denoland/deno/releases/download/v{dv}/deno-x86_64-unknown-linux-gnu.zip',deno_zip,{'github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'},v['deno_official_zip_bytes'])
    require(size==v['deno_official_zip_bytes'] and digest(deno_zip.read_bytes())==v['deno_official_zip_sha256'],'Deno release pinned digest')
    with zipfile.ZipFile(deno_zip) as z:
        require(z.namelist()==['deno'] and z.getinfo('deno').file_size<200_000_000,'Deno archive exact member')
        (root/'deno').write_bytes(z.read('deno'))
    (root/'deno').chmod(0o755)
    print(json.dumps({'stage':'tools','node_archive_sha256':match[0],'deno_archive_sha256':v['deno_official_zip_sha256'],'node_checksum_origin':'nodejs.org','deno_digest_origin':'denoland/deno GitHub release asset'},sort_keys=True))

def proxy_authority(method,authority):
    require(method=='CONNECT','CONNECT only')
    require(authority in {h+':443' for h in PACKAGE_HOSTS},'registry HTTPS allowlist')
    return authority.rsplit(':',1)[0]

def serve_proxy(port):
    """Loopback CONNECT-only proxy. Restricted runner UID may reach ONLY this port."""
    import http.server, socket, select, ipaddress, threading, time
    class Handler(http.server.BaseHTTPRequestHandler):
        timeout=30
        def log_message(self,*args): pass
        def do_CONNECT(self):
            try: host=proxy_authority(self.command,self.path)
            except ValueError:
                print('registry proxy rejected destination',flush=True)
                self.send_error(403);return
            upstream=None
            try:
                addresses=socket.getaddrinfo(host,443,type=socket.SOCK_STREAM)
                require(bool(addresses),'registry DNS')
                # Do not connect to local or reserved destinations.
                for family,typ,proto,_,addr in addresses:
                    require(ipaddress.ip_address(addr[0]).is_global,'registry public address')
                family,typ,proto,_,addr=addresses[0]
                upstream=socket.socket(family,typ,proto);upstream.settimeout(20);upstream.connect(addr)
                require(ipaddress.ip_address(upstream.getpeername()[0]).is_global,'registry peer')
                print('registry CONNECT '+host,flush=True)
                self.send_response(200,'Connection established');self.end_headers()
                sockets=[self.connection,upstream]
                while True:
                    ready,_,_=select.select(sockets,[],[],60)
                    if not ready:break
                    for a in ready:
                        data=a.recv(65536)
                        if not data:return
                        (upstream if a is self.connection else self.connection).sendall(data)
            except (OSError,ValueError):
                print('registry connection stopped',flush=True)
            finally:
                if upstream:upstream.close()
        def do_GET(self): self.send_error(403)
        do_POST=do_GET
    http.server.ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()

def registry_metadata(output,graph_path):
    """Execute only under the restricted UID/HTTPS proxy in the actual runner."""
    import urllib.request,ssl
    g=json.loads(graph_path.read_text())
    op=urllib.request.build_opener(urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    sources={}
    for name,version,key in [('@ton/ton','16.3.0',next(k for k in g['npm'] if k.startswith('@ton/ton@16.3.0_'))),('zod','4.6.6','zod@4.6.6')]:
        url='https://registry.npmjs.org/'+urllib.parse.quote(name,safe='')+'/'+version
        with op.open(urllib.request.Request(url,headers={'User-Agent':'Freegment-W08-stage-a-qualification'}),timeout=30) as response:
            safe_url(response.geturl(),{'registry.npmjs.org'})
            data=response.read(1_000_001)
        require(len(data)<=1_000_000,'npm metadata bound')
        m=json.loads(data)
        require(m['name']==name and m['version']==version,'official package identity')
        require(m['dist']['integrity']==g['npm'][key]['integrity'],'official npm integrity discrepancy')
        safe_url(m['dist']['tarball'],{'registry.npmjs.org'})
        sources[name]={'version':version,'integrity':m['dist']['integrity'],'zod_range':m.get('dependencies',{}).get('zod'),'origin':'registry.npmjs.org'}
    require(isinstance(sources['@ton/ton']['zod_range'],str),'missing official dependency range')
    output.write_text(json.dumps(sources,sort_keys=True)+'\n')
    print(json.dumps({'stage':'official_metadata','metadata':sources},sort_keys=True))

# REVIEW-ONLY delta: each required original import must resolve from its actual
# source module to the exact approved npm package ID in that entry's code graph.
# The exact scratch-only mapping and scoped override are in the bound 07 trial policy.
TON_RESOLVED_ID = '@ton/ton@16.3.0_@ton+core@0.63.1_@ton+crypto@3.3.0'
TON_REQUIRED_EDGES={'@ton/core@0.63.1_@ton+crypto@3.3.0','@ton/crypto@3.3.0','axios@1.22.0','dataloader@2.2.3','zod@4.6.6'}
# From the exact, independently verified npm @scure/bip39@2.4.0 release.
# A matching package ID alone does not prove this resolved submodule.
BIP39_ENGLISH_SHA256 = 'd87a52ebb094d166717691e624aea3a1bcd45dd04e6c7748e8edb7ae10f3c458'
BIP39_ENGLISH_SPEC = '@scure/bip39@2.4.0/wordlists/english.js'

def entry_required_imports(entry):
    root='supabase/functions/'
    pairs={
        'ton-proof-verify/index.ts': [('ton-proof-verify/index.ts','npm:@ton/ton',TON_RESOLVED_ID)],
        'v4-ops-wallet-login/index.ts': [('v4-ops-wallet-login/index.ts','npm:@ton/ton',TON_RESOLVED_ID)],
        'v4-ops-wallet-verify/index.ts': [('v4-ops-wallet-verify/index.ts','npm:@ton/ton',TON_RESOLVED_ID)],
        'v4-ops-wallet-step/index.ts': [('v4-ops-wallet-step/verify.ts','npm:@ton/ton',TON_RESOLVED_ID)],
        'v3-mainnet-settlement-sign/index.ts': [
            ('v3-mainnet-settlement-sign/index.ts','npm:@ton/ton@16.3.0',TON_RESOLVED_ID),
            ('v3-mainnet-settlement-sign/index.ts','npm:@ton/crypto@3.3.0','@ton/crypto@3.3.0'),
            ('v3-mainnet-settlement-sign/index.ts','npm:@scure/bip39@2.4.0','@scure/bip39@2.4.0'),
            ('v3-mainnet-settlement-sign/index.ts','npm:@scure/bip39@2.4.0/wordlists/english.js','@scure/bip39@2.4.0')],
        'marketplace-v3-mainnet-purchase-intent/index.ts': [
            ('_shared/v4-signed-anchor.ts','npm:@ton/crypto@3.3.0','@ton/crypto@3.3.0')],
        'create-v4-premium-stablecoin-order/index.ts': [
            ('create-v4-premium-stablecoin-order/index.ts','npm:qrcode@1.5.4','qrcode@1.5.4')],
    }
    # This only requires an exact npm result IF a later separately approved
    # same-version origin mapping exists. Existing esm.sh denial is unchanged.
    for name in ('admin-resolve-nft','getgems-catalog-sync','gift-public-details','telegram-nft-index-sync'):
        path=name+'/index.ts'
        pairs[path]=[(path,'https://esm.sh/@supabase/supabase-js@2.49.1','@supabase/supabase-js@2.49.1')]
    return {(root+source, literal, pkg) for source,literal,pkg in pairs.get(entry.removeprefix(root),[])}

def unique_graph_fields(pairs):
    obj=dict(pairs)
    require(len(obj)==len(pairs),'duplicate graph JSON field')
    return obj


def read_graph(path):
    raw=path.read_bytes()
    return json.loads(raw.decode('utf-8'),object_pairs_hook=unique_graph_fields),digest(raw)


def graph_value_identity(record,key,approved_npm):
    # Graph values may contain paths, query strings or other private text.
    # Only a fixed JSON type, content fingerprint and an exact frozen public
    # npm identity may leave the isolated graph. Never emit arbitrary values.
    if not isinstance(record,dict) or key not in record:return {'present':False,'type':'missing'}
    value=record[key]
    typ={str:'string',dict:'object',list:'array',bool:'boolean',int:'integer',float:'number',type(None):'null'}.get(type(value),'unknown')
    out={'present':True,'type':typ}
    if isinstance(value,str):
        body=value.encode('utf-8',errors='surrogatepass')
        out.update({'sha256':digest(body),'utf8_surrogatepass_bytes':len(body)})
        if key=='specifier':
            out['scheme']=next((x for x in ('file','npm','jsr','node','https','http','data','blob') if value.startswith(x+':')),'other')
            # Only exact matches against the already approved package IDs.
            if value.startswith('npm:'):
                pkg=value.removeprefix('npm:').removeprefix('/')
                if pkg in approved_npm:out['approved_npm_identity']=pkg
        elif key=='npmPackage':
            pkg=value.removeprefix('npm:')
            if pkg in approved_npm:out['approved_npm_identity']=pkg
    return out


def graph_module_record_identity(mod,approved_npm):
    canonical=json.dumps(mod,sort_keys=True,ensure_ascii=True,separators=(',',':')).encode('ascii')
    kind=mod.get('kind') if isinstance(mod,dict) else None
    return {'record_type':{dict:'object',list:'array',str:'string',bool:'boolean',int:'integer',float:'number',type(None):'null'}.get(type(mod),'unknown'),
            'record_sha256_canonical_json':digest(canonical),
            'kind':kind if isinstance(kind,str) and kind in ('esm','npm','node','external','json','wasm','asserted','script') else 'other',
            'specifier':graph_value_identity(mod,'specifier',approved_npm),
            'npm_package':graph_value_identity(mod,'npmPackage',approved_npm)}


def register_graph_module(mod,modules,positions,*,entry,entry_number,graph_sha256,position,module_count,approved_npm):
    # Preserve exact raw specifier identity: no normalization, merging, alias
    # substitution, or deduplication. Repeated records, even identical, STOP.
    reason=None
    spec=None
    previous=None
    if not isinstance(mod,dict):reason='MODULE_RECORD_NOT_OBJECT'
    elif mod.get('error'):reason='MODULE_RESOLUTION_ERROR'
    elif 'specifier' not in mod:reason='MODULE_SPECIFIER_MISSING'
    elif not isinstance(mod['specifier'],str):reason='MODULE_SPECIFIER_NOT_STRING'
    else:
        spec=mod['specifier']
        if not spec or not spec.strip():reason='MODULE_SPECIFIER_EMPTY'
        elif spec in modules:
            reason='MODULE_SPECIFIER_DUPLICATE'
            previous=positions[spec]
    if reason is not None:
        current=graph_module_record_identity(mod,approved_npm)
        report={'stage':'graph_module_identity_failure','result':'HOLD','reason':reason,
                'entry':entry,'entry_number_1based':entry_number,'graph_sha256':graph_sha256,
                'module_count':module_count,'module_position_1based':position,'current':current}
        if previous is not None:
            prior=graph_module_record_identity(modules[spec],approved_npm)
            report.update({'previous_position_1based':previous,'previous':prior,
                           'identical_canonical_record':prior['record_sha256_canonical_json']==current['record_sha256_canonical_json']})
        # stderr stays visible even when the final graph recheck redirects stdout.
        print(json.dumps(report,sort_keys=True,separators=(',',':')),file=sys.stderr,flush=True)
        require(False,'module resolution error' if reason=='MODULE_RESOLUTION_ERROR' else 'duplicate or invalid graph module')
    modules[spec]=mod
    positions[spec]=position
    return spec


# Deno 2.9.9 info v1 rewrites two request leaves to one name/version.
# This is a proof about one exact graph, never a registration rule.
_ADMIN_ENTRY='supabase/functions/admin-product-management/index.ts'
_ADMIN_CORE='@ton/core@0.63.1_@ton+crypto@3.3.0'
_ADMIN_NV='npm:/@ton/core@0.63.1'
_ADMIN_REQUESTS={'npm:@ton/core':(9,False),'npm:@ton/core@0.63.1':(62,True)}

def _admin_sources(q,ctrl,contract):
    a=contract['stage_a']
    require(contract['candidate_tree']==TREE and contract['source_manifest_sha256']==MANIFEST and
            contract['pack_sha256']==SHA and a['deno_version']=='2.9.9' and
            a['deno_official_zip_sha256']=='96d071a7efe3104f3aab665ea4cfd7be8268a9b0e1ecdb4648b0108da91dd909',
            'admin runtime binding')
    v=subprocess.run(['deno','--version'],capture_output=True,check=True,timeout=5)
    require(v.stdout.splitlines()[0].split()[:2]==[b'deno',b'2.9.9'],'admin Deno version')
    manifest=(ctrl/'final-tree.tsv').read_bytes()
    require(digest(manifest)==MANIFEST,'admin source manifest')
    pins={path:meta.split()[2] for meta,path in
          (line.split('\t',1) for line in manifest.decode().splitlines())}
    require(pins[_ADMIN_ENTRY]=='0e6e05c48bcc05a5f8ea0ba311dfe7421d1886a0','admin root blob')
    def source(path):
        f=q/path
        require(f.resolve()==q.resolve()/path and f.is_file(),'admin source path')
        b=f.read_bytes()
        require(hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()==pins[path],
                'admin source bytes')
        return b.decode().splitlines()
    lines=source(_ADMIN_ENTRY)
    require(lines[8]=='import {toNano} from "npm:@ton/core";' and
            lines[61].strip()=='const {Address}=await import("npm:@ton/core@0.63.1");','admin source imports')
    helpers={lit:'supabase/functions/'+lit[3:] for line in lines
             for lit in re.findall(r'from "(\.\./_shared/[a-z0-9-]+\.ts)"',line)}
    require(len(helpers)==7,'admin shared sources')
    for path in helpers.values():source(path)
    return lines,helpers

# Numbers are the eleven original request assertions, in evaluation order.
# Keep untrusted values out of the report, including exception text and keys.
_REQUEST_LINES=(386,397,400,402,407,411,416,419,423,426,427)
_REQUEST_ABSENT=object()

def _request_failure(trace,error):
    errors=((ValueError,'VALUE_ERROR'),(TypeError,'TYPE_ERROR'),(KeyError,'KEY_ERROR'),
            (IndexError,'INDEX_ERROR'),(AttributeError,'ATTRIBUTE_ERROR'),(OSError,'OS_ERROR'),
            (subprocess.SubprocessError,'SUBPROCESS_ERROR'))
    out=dict(trace)
    out['matched']=False if isinstance(error,ValueError) and trace['reason']!='EXCEPTION' else None
    out['exception']=next((name for cls,name in errors if isinstance(error,cls)),'OTHER')
    return out

def _admin_jsr_prefill(proposal,contract,ctx,trace):
    # Deno v1 serializes lock metadata even for an entry with no JSR edges.
    # Derive it only from the pinned trial inputs, never from the reported graph.
    trace['reason']='LOCK_IDENTITY'
    stage=contract['stage_a']
    pins=stage['trial_graph_files']
    lock,lock_sha=read_graph(proposal)
    require(lock_sha==ctx['lock_sha256']==stage['scratch_graph_sha256']==
            pins[BASE+'edge-07-trial.lock.json']['sha256']==
            '84c276a6bf4a21d788341255191458f8a32f1c74fbebcf1d46221224197fe5fe' and
            lock['version']=='5','admin JSR trial lock')
    specs={k:v for k,v in lock['specifiers'].items() if k.startswith('jsr:')}
    require(specs=={'jsr:@supabase/functions-js@*':'2.120.1'},'admin JSR specifier')
    request,version=next(iter(specs.items()))
    key=request[4:]
    target=key.rsplit('@',1)[0]+'@'+version
    trace['reason']='POLICY_IDENTITY'
    policy,policy_sha=read_graph(proposal.parent/'edge-07-policy.json')
    require(policy_sha==ctx['policy_sha256']==pins[BASE+'edge-07-policy.json']['sha256'] and
            ctx['_policy']==policy and ctx['trial_only'] is True and ctx['official_range_pass'] is False
            and policy['jsr']==lock['jsr'] and set(lock['jsr'])=={target},'admin JSR policy')
    trace['reason']='JSR_IDENTITY'
    require(type(ctx['jsr']) is dict and set(ctx['jsr'])=={target},'admin JSR receipt')
    evidence=ctx['jsr'][target]
    trace['reason']='JSR_ORIGIN'
    require(evidence['origin']=='https://jsr.io/','admin JSR origin')
    trace['reason']='JSR_INTEGRITY'
    require(evidence['metadata_sha256']==lock['jsr'][target]['integrity'] and
            type(evidence['manifest']) is dict,'admin JSR metadata')
    return {key:target}

def _admin_request_edges(d,q,lines,helpers,trace=None,*,proposal,contract,ctx):
    if trace is None:trace={}
    absent=_REQUEST_ABSENT
    kinds={dict:'object',list:'array',str:'string',bool:'boolean',int:'integer',float:'number',
           type(None):'null',set:'set'}
    top={k:'NOT_EVALUATED' for k in ('roots','redirects','imports','packages')}
    trace.update(top=top,assertion=1,baseline_line=_REQUEST_LINES[0],field='root_uri',
                 reason='EXCEPTION',module_position_1based=None,dependency_position_1based=None,
                 module_role=None,edge_role=None,expected_source_line=None,previous_position_1based=None,
                 frozen_jsr_equal=None,frozen_jsr_key_present=None,frozen_jsr_target_equal=None)
    def watch(n,field,value,kind,reason='VALUE',count=None):
        # Observe only the operand being evaluated. Return it unchanged, even
        # for a wrong type. Only the original checks below decide admission.
        present=value is not absent
        size=len(value) if type(value) in (dict,list,set) else None
        if not present:reason='MISSING'
        elif kind and type(value) is not kind:reason='TYPE'
        elif count is not None and size!=count:reason='COUNT'
        offset=(n==4 and field=='dependencies' or n==5 and field.startswith('code') or
                n==6 and field!='isDynamic' or n==8 and field.endswith(('.line','.character')))
        trace.update(assertion=n,baseline_line=_REQUEST_LINES[n-1]+int(offset),field=field,reason=reason,
                     present=present,expected_type=kinds.get(kind,'absent'),
                     actual_type=kinds.get(type(value),'other') if present else 'absent',
                     expected_count=count,actual_count=min(size,10000) if size is not None else None)
        return value
    def exact_fields(field,value,keys):
        # Only count known missing/extra fields on this one object. No user key is emitted.
        watch(8,field,value,dict,'KEYS',len(keys))
        actual=set(value)
        if actual!=keys and type(value) is dict:
            trace['missing_fields']=sorted(keys-actual)
            trace['extra_count']=min(10000,len(actual-keys))
        return actual==keys
    def take(n,field,obj,key,kind,reason='VALUE',count=None):
        if not isinstance(obj,dict):
            watch(n,field,obj,dict)
            return obj[key]  # preserve the original exception
        watch(n,field,obj.get(key,absent),kind,reason,count)
        return obj[key]
    def excludes(n,field,obj,key):
        ok=key not in obj
        if not ok:watch(n,field,obj[key],None,'FORBIDDEN')
        return ok
    def dynamic_flag(n,dep):
        watch(n,'isDynamic',dep.get('isDynamic',absent),bool)
        return dep.get('isDynamic',False)
    def header(field,expected):
        top[field]='FAIL'
        value=watch(1,field,d.get(field,absent),type(expected),count=len(expected))
        if field=='packages':
            trace['baseline_line']=387
            key,target=next(iter(expected.items()))
            trace['frozen_jsr_equal']=value==expected
            if type(value) is dict:
                trace['frozen_jsr_key_present']=key in value
                if key in value:trace['frozen_jsr_target_equal']=value[key]==target
                if len(value)==1 and value!=expected:
                    trace['reason']='KEY' if key not in value else 'TARGET'
            ok=(type(value) is dict and len(value)==1 and value==expected and
                value==_admin_jsr_prefill(proposal,contract,ctx,trace))
        elif field=='imports':ok=d.get('imports',[])==[]
        else:ok=d[field]==expected
        if ok:top[field]='PASS' if value is not absent else 'DEFAULT'
        elif field=='redirects' and type(value) is dict:
            # Only these three known roles can appear, never a graph key or target.
            for tag,key in zip(('static_core','dynamic_core','supabase'),expected):
                if value.get(key,absent)!=expected[key]:
                    trace['edge_role']=tag
                    if key not in value:trace['reason']='MISSING'
                    elif type(value[key]) is not str:trace['reason']='TYPE'
                    break
        return ok
    root=(q/_ADMIN_ENTRY).resolve().as_uri()
    supa='@supabase/supabase-js@2.118.0'
    other='npm:'+supa
    redirects={lit:_ADMIN_NV for lit in _ADMIN_REQUESTS}
    redirects[other]='npm:/'+supa
    require(header('roots',[root]) and header('redirects',redirects) and
            header('imports',[]) and header('packages',{'@supabase/functions-js@*':'@supabase/functions-js@2.120.1'}),
            'admin exact redirects')
    # Account for all sources and inbound claims, including non-core imports.
    watch(2,'source_uri',root,str,'EXCEPTION')
    local={lit:(q/path).resolve().as_uri() for lit,path in helpers.items()}
    wanted={uri:{} for uri in local.values()}
    wanted[local['../_shared/v4-cached-rate.ts']]={other:other}
    wanted[root]={**local,**{lit:lit for lit in redirects}}
    remaining=set(wanted)|{redirects[other]}
    evidence={}
    seen_modules={}
    def role(lit):
        if lit=='npm:@ton/core':return 'static_core'
        if lit=='npm:@ton/core@0.63.1':return 'dynamic_core'
        if lit==other:return 'supabase'
        return 'shared' if isinstance(lit,str) and lit in local else 'other'
    def position_ok(side,pos):
        label='span.start' if side=='start' else 'span.end'
        return (exact_fields(label,pos,{'line','character'}) and
                type(take(8,label+'.line',pos,'line',int)) is int and pos['line']==line-1 and
                type(take(8,label+'.character',pos,'character',int)) is int)
    for i,mod in enumerate(take(2,'modules',d,'modules',list)[:9],1):
        trace.update(module_position_1based=i,dependency_position_1based=None,module_role='other',
                     edge_role=None,expected_source_line=None,previous_position_1based=None)
        spec=take(2,'module.specifier',mod,'specifier',str)
        if isinstance(spec,str):
            trace['module_role']=('root' if spec==root else 'supabase' if spec==redirects[other]
                                  else 'shared' if spec in wanted else 'other')
            trace['previous_position_1based']=seen_modules.get(spec)
            trace['reason']='DUPLICATE' if spec in seen_modules else 'UNEXPECTED'
        require(spec in remaining and
                excludes(2,'module.error',mod,'error') and
                excludes(2,'module.typesDependency',mod,'typesDependency'),
                'admin source identity')
        remaining.remove(spec)
        seen_modules[spec]=i
        if spec==redirects[other]:
            leaf={'kind':'npm','specifier':spec,'npmPackage':supa}
            ok=mod==leaf
            if not ok:
                watch(3,'leaf.fields',mod,dict,'KEYS',3)
                for key in leaf:
                    if mod.get(key,absent)!=leaf[key]:
                        watch(3,'leaf.'+key,mod.get(key,absent),str)
                        break
            require(ok,'admin second package')
            continue
        require(take(4,'module.kind',mod,'kind',str)=='esm' and
                excludes(4,'module.npmPackage',mod,'npmPackage') and
                isinstance(watch(4,'dependencies',mod.get('dependencies',[]),list),list),
                'admin local module')
        pending=wanted[spec].copy()
        seen_edges={}
        for j,dep in enumerate(mod.get('dependencies',[]),1):
            trace.update(dependency_position_1based=j,edge_role='other',expected_source_line=None,
                         previous_position_1based=None)
            lit=take(5,'edge.specifier',dep,'specifier',str)
            if isinstance(lit,str):
                trace.update(edge_role=role(lit),expected_source_line=_ADMIN_REQUESTS.get(lit,(None,))[0],
                             previous_position_1based=seen_edges.get(lit),
                             reason='DUPLICATE' if lit in seen_edges else 'UNEXPECTED')
            require(lit in pending and
                    set(watch(5,'edge.fields',dep,dict,'KEYS'))<={'specifier','code','isDynamic','npmPackage'} and
                    set(take(5,'code',dep,'code',dict,'KEYS'))<={'specifier','span'} and
                    take(5,'code.specifier',dep['code'],'specifier',str)==pending.pop(lit),
                    'admin exact source code edges')
            seen_edges[lit]=j
            if lit not in _ADMIN_REQUESTS:
                require(dynamic_flag(6,dep) is False and
                        (watch(6,'npmPackage',dep.get('npmPackage',absent),str)==supa if lit==other
                         else excludes(6,'edge.npmPackage',dep,'npmPackage')),
                        'admin unrelated edge')
                continue
            line,dynamic=_ADMIN_REQUESTS[lit]
            require(watch(7,'source',spec,str)==root and
                    dynamic_flag(7,dep) is dynamic and
                    take(7,'npmPackage',dep,'npmPackage',str)==_ADMIN_CORE,'admin request identity')
            span=take(8,'span',dep['code'],'span',dict)
            require(exact_fields('span',span,{'start','end'}) and all(position_ok(side,pos)
                    for side,pos in span.items()),'admin request line')
            start,end=span['start']['character'],span['end']['character']
            require(0<=watch(9,'span.start.character',start,int,'BOUNDS')<
                    watch(9,'span.end.character',end,int,'BOUNDS')<=len(lines[line-1]) and
                    watch(9,'span.slice',lines[line-1][start:end],str,'SLICE') in (lit,'"'+lit+'"'),
                    'admin request span')
            evidence[lit]={'line':line,'dynamic':dynamic,'raw_edge':dep,'resolved':redirects[lit]}
        trace.update(dependency_position_1based=None,edge_role=None,expected_source_line=None,
                     previous_position_1based=None)
        if pending:
            missing=next(iter(pending))
            trace.update(edge_role=role(missing),expected_source_line=_ADMIN_REQUESTS.get(missing,(None,))[0])
        require(not watch(10,'pending',pending,dict,'MISSING'),'admin missing source edge')
    trace.update(module_position_1based=None,module_role=None,edge_role=None,expected_source_line=None)
    require(not watch(11,'remaining',remaining,set,'MISSING') and
            watch(11,'evidence',evidence,dict,'KEYS',2).keys()==_ADMIN_REQUESTS.keys(),
            'admin complete request pair')
    return evidence

def _admin_five_packages(d,q,proposal,contract,ctx,edges,paths):
    lock,lock_sha=read_graph(proposal)
    require(lock_sha==ctx['lock_sha256']==contract['stage_a']['scratch_graph_sha256']==
            '84c276a6bf4a21d788341255191458f8a32f1c74fbebcf1d46221224197fe5fe' and
            digest((q/'supabase/functions/deno.lock').read_bytes())==lock_sha and lock['version']=='5',
            'admin frozen trial lock')
    for key in ('npm:@ton/core@*','npm:@ton/core@0.63.1'):
        require('@ton/core@'+lock['specifiers'][key]==_ADMIN_CORE,'admin request lock target')
    policy=ctx['_policy']
    require(ctx['policy_sha256']==contract['stage_a']['trial_graph_files'][BASE+'edge-07-policy.json']['sha256']
            and ctx['trial_only'] is True and ctx['official_range_pass'] is False,'admin trial provenance')
    crypto='@ton/crypto@3.3.0'
    primitives='@ton/crypto-primitives@2.1.0'
    expected={_ADMIN_CORE:{crypto},crypto:{primitives,'jssha@3.2.0','tweetnacl@1.0.3'},
              primitives:{'jssha@3.2.0'},'jssha@3.2.0':set(),'tweetnacl@1.0.3':set()}
    require(trial07.closure(edges,{_ADMIN_CORE})==set(expected),'admin five package closure')
    registry='https://registry.npmjs.org/'
    proofs={}
    for k,deps in expected.items():
        name,version=trial07.name(k),trial07.version(k)
        row=d['npmPackages'][k]; pub=ctx['npm'][k]; approved=policy['npm'][k]
        require([i for i in edges if trial07.name(i)==name]==[k] and edges[k]==deps and
                row['name']==name and row['version']==version and sorted(row['dependencies'])==sorted(deps)
                and 'error' not in row,'admin package identity and edges')
        require(row['registryUrl']==pub['origin']==approved['origin']==registry and
                pub['verified_integrity']==approved['integrity']==lock['npm'][k]['integrity'] and
                pub['manifest_sha256']==pub['files']['package.json']['sha256'],'admin publication evidence')
        p=paths[k]
        require(p.is_absolute() and row['localPath']==str(p) and list(paths.values()).count(p)==1 and
                ctx['_verified_paths'].get(k,str(p))==str(p),'admin physical instance')
        proofs[k]={'path_sha256':digest(os.fsencode(p)),'files':len(pub['files']),
                   'manifest_sha256':pub['manifest_sha256'],'integrity':pub['verified_integrity']}
    # A path hit from an earlier entry cannot exempt even one file here.
    fresh=dict(ctx,_verified_paths={})
    trial07.verify_packages(set(expected),paths,fresh)
    require(fresh['_verified_paths'].keys()==expected.keys(),'admin fresh verification')
    ctx['_verified_paths'].update(fresh['_verified_paths'])
    return proofs

def _admin_pair(d,q,proposal,contract,ctx,edges,paths,ordinal,graph_sha256):
    phase='shape'
    try:
        rows=d['modules']
        leaf={'kind':'npm','specifier':_ADMIN_NV,'npmPackage':_ADMIN_CORE}
        require(ordinal==10 and type(d['version']) is int and d['version']==1 and
                len(rows)==11 and rows[9:]==[leaf,leaf],'admin exact leaf pair')
        # Diagnose original positions before request validation consumes them.
        # Only row 11 is deferred to the full pair proof below.
        phase='identity'
        prefix={}; positions={}; approved=set(edges)
        for pos,row in enumerate(rows[:10],1):
            register_graph_module(row,prefix,positions,entry=_ADMIN_ENTRY,entry_number=ordinal,
                                  graph_sha256=graph_sha256,position=pos,
                                  module_count=len(rows),approved_npm=approved)
        phase='source_runtime'
        lines,helpers=_admin_sources(q,proposal.parent,contract)
        phase='requests'
        trace={}
        requests=_admin_request_edges(d,q,lines,helpers,trace,proposal=proposal,contract=contract,ctx=ctx)
        phase='packages'
        proofs=_admin_five_packages(d,q,proposal,contract,ctx,edges,paths)
    except (ValueError,TypeError,KeyError,IndexError,AttributeError,OSError,subprocess.SubprocessError) as error:
        if phase=='identity':raise  # Preserve the registrar's redacted reason and positions.
        report={'stage':'admin_core_pair','result':'HOLD','phase':phase,
                'entry':_ADMIN_ENTRY,'graph_sha256':graph_sha256}
        if phase=='requests':
            if not isinstance(graph_sha256,str) or not re.fullmatch('[0-9a-f]{64}',graph_sha256):
                report['graph_sha256']=None
            try:
                report['diagnostic']=_request_failure(trace,error)
            except Exception:
                report['diagnostic']={'reason':'UNCLASSIFIED'}
        print(json.dumps(report),file=sys.stderr,flush=True)
        # On malformed occurrences retain the original six-way diagnostic too.
        if phase=='shape' and isinstance(d.get('modules'),list):
            rejected={}; positions={}
            for pos,row in enumerate(d['modules'],1):
                register_graph_module(row,rejected,positions,entry=_ADMIN_ENTRY,entry_number=ordinal,
                                      graph_sha256=graph_sha256,position=pos,
                                      module_count=len(d['modules']),approved_npm={_ADMIN_CORE})
        raise ValueError('admin core pair proof failed: '+phase) from None
    # Row order does not identify an originating edge. Preserve both records
    # and both requests independently. Only the traversal view is shared.
    return rows[:9]+[leaf],{'stage':'admin_core_pair','entry':_ADMIN_ENTRY,'deno':'2.9.9',
            'graph_sha256':graph_sha256,'raw_count':11,'occurrences':{'10':rows[9],'11':rows[10]},
            'requests':requests,'packages':proofs}


_ORDER_ENTRY='supabase/functions/create-manual-product-order/index.ts'
_ORDER_SUPA='@supabase/supabase-js@2.118.0'

def _order_sources(q,ctrl,contract):
    a=contract['stage_a']
    require(contract['candidate_tree']==TREE and contract['source_manifest_sha256']==MANIFEST and
            contract['pack_sha256']==SHA and a['edge_entrypoints'][16]==_ORDER_ENTRY and
            a['deno_version']=='2.9.9' and a['deno_official_zip_sha256']==
            '96d071a7efe3104f3aab665ea4cfd7be8268a9b0e1ecdb4648b0108da91dd909','order runtime binding')
    version=subprocess.run(['deno','--version'],capture_output=True,check=True,timeout=5)
    require(version.stdout.splitlines()[0].split()[:2]==[b'deno',b'2.9.9'],'order Deno runtime')
    data=(ctrl/'final-tree.tsv').read_bytes()
    require(digest(data)==MANIFEST,'order frozen manifest')
    pins={path:meta for meta,path in (line.split('\t',1) for line in data.decode().splitlines())}
    sources={}
    for role,blob in [('index.ts','fc90de89cb942fcd779f7d0347d2bad0f7b27e2f'),
                      ('shared/auth.ts','bf087d355c314d04f8934352364fb9dec475ba4a'),
                      ('shared/ton-address.ts','9e33c6bd882af50ea4bccf7eb15f9aa21fba2713')]:
        path=Path(_ORDER_ENTRY).parent/role
        f=q/path
        require(pins[path.as_posix()]=='100644 blob '+blob and f.resolve()==q.resolve()/path and
                f.is_file(),'order source identity')
        b=f.read_bytes()
        require(hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()==blob,'order source bytes')
        sources[role]=(f.resolve().as_uri(),b.decode().splitlines(),len(b))
    return sources

def _order_requests(d,sources,trace):
    # All spans include both quotes. The local targets must be reached through
    # these code edges, never through a type edge, an alias or a second root.
    root,auth,address='index.ts','shared/auth.ts','shared/ton-address.ts'
    supa='npm:'+_ORDER_SUPA
    redirects={'npm:@ton/core':_ADMIN_NV,'npm:@ton/core@0.63.1':_ADMIN_NV,supa:'npm:/'+_ORDER_SUPA}
    trace['phase']='headers'
    require(d['roots']==[sources[root][0]] and d['redirects']==redirects and d.get('imports',[])==[]
            and set(d)<={'version','roots','modules','imports','packages','redirects','npmPackages'},
            'order direct redirects')
    # (literal, one-based line, zero-based start, local target or None)
    expected={root:[(supa,1,29,None),('npm:@ton/core',2,24,None),('./shared/auth.ts',3,43,auth)],
              auth:[(supa,1,29,None),('./ton-address.ts',2,36,address)],
              address:[('npm:@ton/core@0.63.1',1,24,None)]}
    roles={uri:role for role,(uri,_,_) in sources.items()}
    pending=set(roles)|{redirects[supa]}
    paths={root:[root]}
    links={}; requests={}
    for pos,row in enumerate(d['modules'][:4],1):
        trace.update(phase='source_module',module_position_1based=pos,dependency_position_1based=None)
        uri=row['specifier']
        require(uri in pending,'order source set')
        pending.remove(uri)
        if uri==redirects[supa]:
            require(row=={'kind':'npm','specifier':uri,'npmPackage':_ORDER_SUPA},'order Supabase leaf')
            continue
        role=roles[uri]
        _,lines,size=sources[role]
        trace['source']=role
        require(row['kind']=='esm' and set(row)<={'kind','specifier','dependencies','mediaType','size','local'}
                and ('local' not in row or row['local']==urllib.parse.unquote(urllib.parse.urlsplit(uri).path))
                and ('size' not in row or type(row['size']) is int and row['size']==size)
                and row.get('mediaType','TypeScript')=='TypeScript' and type(row['dependencies']) is list,
                'order source module')
        wanted={lit:(line,start,target) for lit,line,start,target in expected[role]}
        for n,dep in enumerate(row['dependencies'],1):
            trace.update(phase='literal',dependency_position_1based=n)
            lit=dep['specifier']
            require(lit in wanted,'order unexpected or repeated edge')
            line,start,target=wanted.pop(lit)
            end=start+len(lit)+2
            trace.update(phase='static_code',line=line)
            require(set(dep)<={'specifier','code','npmPackage','isDynamic'} and
                    dep.get('isDynamic',False) is False and set(dep['code'])=={'specifier','span'} and
                    dep['code']['specifier']==(sources[target][0] if target else lit),'order static edge')
            trace['phase']='source_span'
            span=dep['code']['span']
            require(lines[line-1][start:end]=='"'+lit+'"' and set(span)=={'start','end'} and
                    all(type(span[k]) is dict and span[k]=={'line':line-1,'character':col} and
                        all(type(x) is int for x in span[k].values())
                        for k,col in [('start',start),('end',end)]),'order source position')
            trace['phase']='target'
            if target:
                require('npmPackage' not in dep,'order local package claim')
                links[role]=target
            elif lit==supa:
                require(dep['npmPackage']==_ORDER_SUPA,'order Supabase peer')
            else:
                require(dep['npmPackage']==_ADMIN_CORE,'order core peer')
                requests[lit]={'source':role,'line':line,'dynamic':False,'raw_edge':dep,
                               'resolved':redirects[lit],'module_position':pos,'dependency_position':n}
            trace.pop('line')
        trace.update(phase='missing_edge',dependency_position_1based=None)
        require(not wanted,'order missing source edge')
        trace.pop('source')
    trace.update(phase='code_paths',module_position_1based=None)
    require(not pending and links=={root:auth,auth:address} and requests.keys()==_ADMIN_REQUESTS.keys(),
            'order complete sources')
    for origin in (root,auth):
        paths[links[origin]]=paths[origin]+[links[origin]]
    for req in requests.values():req['code_path']=paths[req['source']]
    return requests

def _order_pair(d,q,proposal,contract,ctx,edges,paths,ordinal,graph_sha256):
    # Only the last two rows may share a traversal node. No request is
    # attributed to a leaf based on its order in Deno's serialized graph.
    trace={'phase':'shape'}
    try:
        rows=d['modules']
        leaf={'kind':'npm','specifier':_ADMIN_NV,'npmPackage':_ADMIN_CORE}
        require(ordinal==17 and type(d['version']) is int and d['version']==1 and
                len(rows)==6 and rows[4:]==[leaf,leaf],'order exact leaf pair')
        trace['phase']='identity'
        prefix={}; positions={}
        for pos,row in enumerate(rows[:5],1):
            register_graph_module(row,prefix,positions,entry=_ORDER_ENTRY,entry_number=ordinal,
                                  graph_sha256=graph_sha256,position=pos,module_count=6,approved_npm=set(edges))
        trace['phase']='source_runtime'
        sources=_order_sources(q,proposal.parent,contract)
        trace['phase']='packages'
        require(d['packages']==_admin_jsr_prefill(proposal,contract,ctx,{}) and
                ctx['_policy']['batch']==contract['stage_a']['batch']==BATCH,'order JSR prefill')
        requests=_order_requests(d,sources,trace)
        trace['phase']='closure'
        lock,_=read_graph(proposal)
        trial07.lock_consistency(ctx['_policy'],lock)
        require(lock['specifiers']['npm:'+_ORDER_SUPA]=='2.118.0','order Supabase lock')
        closure=trial07.closure(edges,{_ADMIN_CORE,_ORDER_SUPA})
        require(len(closure)==14,'order closure size')
        trace['phase']='instances'
        for k in sorted(closure):
            p=paths[k]
            row=d['npmPackages'][k]
            require(row['localPath']==str(p)==ctx['_verified_paths'][k] and p.is_absolute() and
                    p.resolve()==p and list(paths.values()).count(p)==1 and
                    (row['name'],row['version'])==(trial07.name(k),trial07.version(k)) and
                    row['registryUrl']==ctx['npm'][k]['origin']==ctx['_policy']['npm'][k]['origin']
                    =='https://registry.npmjs.org/' and 'error' not in row and
                    ctx['npm'][k]['verified_integrity']==lock['npm'][k]['integrity'] and
                    edges[k]==set(ctx['_policy']['npm'][k]['edges']),'order single instance')
        trace['phase']='five_files'
        proofs=_admin_five_packages(d,q,proposal,contract,ctx,edges,paths)
        trace['phase']='remaining_files'
        trial07.verify_packages(closure-set(proofs),paths,dict(ctx,_verified_paths={}))
    except (ValueError,TypeError,KeyError,IndexError,AttributeError,OSError,subprocess.SubprocessError) as error:
        if trace['phase']=='identity':raise
        if trace['phase']=='shape' and isinstance(d.get('modules'),list):
            rejected={}; positions={}
            for pos,row in enumerate(d['modules'],1):
                register_graph_module(row,rejected,positions,entry=_ORDER_ENTRY,entry_number=ordinal,
                                      graph_sha256=graph_sha256,position=pos,module_count=len(d['modules']),
                                      approved_npm={_ADMIN_CORE})
        print(json.dumps(dict(trace,stage='order_core_pair',result='HOLD',entry=_ORDER_ENTRY,
                              graph_sha256=graph_sha256,occurrence_positions=[5,6],
                              error=type(error).__name__)),file=sys.stderr,flush=True)
        raise ValueError('order core pair proof failed: '+trace['phase']) from None
    return rows[:5],{'stage':'order_core_pair','entry':_ORDER_ENTRY,'deno':'2.9.9',
                     'graph_sha256':graph_sha256,'raw_count':6,'occurrences':{'5':rows[4],'6':rows[5]},
                     'requests':requests,'packages':proofs,'closure':sorted(closure)}


def graph_receipt(q,cache,graphs,proposal,contract,metadata):
    """Offline comparison of 61 actual deno info JSON outputs. Unrecognized format stops."""
    g=json.loads(proposal.read_text()); expected=edge_list(q,contract)
    snapshots=set(); reached=set(); jsr_reached=set(); ton_snapshot=set(); ton_reached=set(); ton_entries_proven=set()
    for i,entry in enumerate(expected):
        try:
            graph_sha256=None
            d,graph_sha256=read_graph(graphs/f'{i:02d}.json')
            # 2.9.9 version 1 serializes Resolution under singular "type". Only
            # the legacy unversioned reader uses "types". Neither is a code edge.
            v1='version' in d
            if v1:require(type(d['version']) is int and d['version']==1,'unexpected Deno info schema')
            type_key='type' if v1 else 'types'
            require(isinstance(d.get('npmPackages',{}),dict) and isinstance(d.get('modules'),list),'unsupported deno info format')
            require(d.get('roots')==[(q/entry).resolve().as_uri()],'graph root mismatch')
            edges,package_paths=trial07.check_snapshot(d,q,cache,metadata)
        except (ValueError,TypeError,KeyError,AttributeError,OSError) as error:
            if entry!=_ORDER_ENTRY:raise
            print(json.dumps(dict(stage='order_core_pair',entry=entry,result='HOLD',phase='snapshot',
                                  graph_sha256=graph_sha256,error=type(error).__name__)),file=sys.stderr,flush=True)
            raise ValueError('order graph snapshot rejected') from None
        ids=set(edges); ton_here={k for k in ids if k==TON_RESOLVED_ID}; module_jsr={}
        require(ids<=set(g['npm']),'actual npm resolution outside proposal')
        if ton_here:
            require(edges[TON_RESOLVED_ID]==TON_REQUIRED_EDGES,'actual TON resolved peer/child edge mismatch')
        modules={}; positions={}
        traversal=d['modules']; pair=None
        if entry==_ADMIN_ENTRY:
            traversal,pair=_admin_pair(d,q,proposal,contract,metadata,edges,package_paths,i+1,graph_sha256)
        elif entry==_ORDER_ENTRY:
            traversal,pair=_order_pair(d,q,proposal,contract,metadata,edges,package_paths,i+1,graph_sha256)
        for position,mod in enumerate(traversal,1):
            spec=register_graph_module(mod,modules,positions,entry=entry,entry_number=i+1,
                                       graph_sha256=graph_sha256,position=position,
                                       module_count=len(d['modules']),approved_npm=ids)
            if spec.startswith('https://'):
                u=safe_url(spec,{'jsr.io'})
                m=re.match(r'^/(@[^/]+/[^/]+)/([^/]+)/',u.path)
                require(m is not None,'unknown JSR module path')
                k=m.group(1)+'@'+m.group(2)
                require(k in g['jsr'],'actual JSR outside proposal')
                module_jsr[spec]=k
                trial07.verify_jsr(mod,k,metadata,cache)
            elif spec.startswith('file:'):
                f=Path(urllib.parse.unquote(urllib.parse.urlsplit(spec).path)).resolve()
                require(f.is_relative_to(q.resolve()) or f.is_relative_to(cache.resolve()),'module outside clean source/cache')
            elif spec.startswith('npm:'):
                require(mod.get('kind')=='npm' and isinstance(mod.get('npmPackage'),str) and mod['npmPackage'].removeprefix('npm:') in ids,'npm module without resolved package identity')
            else: require(spec.startswith(('node:','jsr:')),'unapproved module scheme')
        redirects=d.get('redirects',{})
        require(isinstance(redirects,dict) and all(isinstance(k,str) and isinstance(v,str) for k,v in redirects.items()),'unsupported graph redirects')
        def resolve(spec):
            seen=set()
            while spec in redirects:
                require(spec not in seen,'graph redirect cycle')
                seen.add(spec); spec=redirects[spec]
            require(spec in modules,'resolved graph module absent')
            return spec
        def targets(resolution):
            if resolution is None: return []
            require(isinstance(resolution,dict) and isinstance(resolution.get('specifier'),str) and
                    resolution['specifier'] and 'error' not in resolution,'unsupported or failed graph edge')
            return [resolution['specifier']]
        def type_target(resolution):
            require(isinstance(resolution,dict) and set(resolution)<={'specifier','span','resolutionMode'},
                    'unsupported or failed type resolution')
            target=resolve(targets(resolution)[0])
            require('error' not in modules[target],'failed type target')
            return target
        # Check all reported type resolutions, without seeding unreachable
        # modules. A package claim must agree with the corresponding module.
        jsr_type=None
        for spec,mod in modules.items():
            deps=mod.get('dependencies',[])
            require(isinstance(deps,list),'unsupported module edges')
            declaration=v1 and spec in module_jsr and '_policy' in metadata
            if declaration:require(len(deps)==1,'required JSR declaration type dependency')
            seen_literals=set()
            for dep in deps:
                require(isinstance(dep,dict),'unsupported module dependency')
                if not declaration and not {'type','types','npmPackage'}.intersection(dep):continue
                require(set(dep)<={'specifier','code',type_key,'npmPackage','isDynamic','assertionType','phase'},
                        'unknown or ambiguous dependency fields')
                literal=dep.get('specifier')
                require(isinstance(literal,str) and literal and literal not in seen_literals,'missing or duplicate dependency literal')
                seen_literals.add(literal)
                require('code' not in dep or dep['code'] is not None,'missing code resolution')
                if declaration:
                    require(literal=='npm:openai@^4.52.5' and g['specifiers'].get(literal)=='4.104.0' and
                            'code' not in dep and type_key in dep,'JSR declaration requires the locked type-only import')
                if type_key in dep:
                    target=type_target(dep[type_key])
                    actual=modules[target]
                    if 'npmPackage' in dep or literal.startswith('npm:'):
                        pkg=dep.get('npmPackage')
                        require(isinstance(pkg,str) and pkg.removeprefix('npm:') in ids and actual.get('kind')=='npm' and
                                actual.get('npmPackage','').removeprefix('npm:')==pkg.removeprefix('npm:'),
                                'type edge npm identity mismatch')
                    if declaration:
                        require(target=='npm:/openai@4.104.0' and dep[type_key]['specifier'] in (literal,target)
                                and actual['npmPackage'].removeprefix('npm:')=='openai@4.104.0','JSR type target mismatch')
                        jsr_type={'source':spec,'literal':literal,'key':type_key,'raw':dep[type_key]['specifier'],
                                  'resolved':target,'npmPackage':actual['npmPackage']}
            if 'typesDependency' in mod:
                td=mod['typesDependency']
                require(isinstance(td,dict) and 'dependency' in td and set(td)<={'specifier','dependency'},'unsupported module type dependency')
                type_target(td['dependency'])
        # The original source anchor must be reachable from its root through
        # code edges alone. Types may still contribute to the wider dependency
        # receipt, but cannot establish business execution reachability.
        code_pending=[d['roots'][0]]; code_visited=set()
        while code_pending:
            spec=resolve(code_pending.pop())
            if spec in code_visited: continue
            code_visited.add(spec)
            deps=modules[spec].get('dependencies',[])
            require(isinstance(deps,list),'unsupported code module edges')
            for dep in deps:
                require(isinstance(dep,dict),'unsupported code module dependency')
                code_pending.extend(targets(dep.get('code')))
        # Walk only the given entry's resolved code/type graph. npmPackage is
        # emitted on npm modules and npm import edges by Deno 2.9.9 info.rs.
        # The snapshot supplies transitive package edges, not the entry seeds.
        pending=[d['roots'][0]]; visited=set(); seeds=set(); entry_jsr=set()
        required=entry_required_imports(entry); found_imports=set()
        required_by_module={ (q/source).resolve().as_uri(): {} for source,_,_ in required }
        for source,literal,pkg in required:
            required_by_module[(q/source).resolve().as_uri()][literal]=(source,literal,pkg)
        while pending:
            spec=resolve(pending.pop())
            if spec in visited: continue
            visited.add(spec); mod=modules[spec]
            if spec in module_jsr: entry_jsr.add(module_jsr[spec])
            if mod.get('kind')=='npm':
                require(spec.startswith('npm:') and isinstance(mod.get('npmPackage'),str) and mod['npmPackage'].removeprefix('npm:') in ids,'reachable npm module identity')
                seeds.add(mod['npmPackage'].removeprefix('npm:'))
            dependencies=mod.get('dependencies',[])
            require(isinstance(dependencies,list),'unsupported module edges')
            for dep in dependencies:
                require(isinstance(dep,dict),'unsupported module dependency')
                outgoing=targets(dep.get('code'))+targets(dep.get(type_key))
                pending.extend(outgoing)
                if spec in required_by_module and dep.get('specifier') in required_by_module[spec]:
                    triple=required_by_module[spec][dep['specifier']]
                    target=targets(dep.get('code'))
                    require(len(target)==1,'required original import has no resolved code edge: '+entry)
                    require(spec in code_visited,'required original import source lacks root code path: '+entry)
                    target_spec=resolve(target[0])
                    actual=modules[target_spec]
                    require(actual.get('kind')=='npm' and actual.get('npmPackage','').removeprefix('npm:')==triple[2],
                            'required original import resolved wrong package: '+entry)
                    require(target_spec in code_visited,'required original import target lacks root code path: '+entry)
                    if triple[1].endswith('/wordlists/english.js'):
                        require(target_spec.removeprefix('npm:').removeprefix('/')==BIP39_ENGLISH_SPEC,
                                'required bip39 English resolved subpath mismatch')
                        package_root=package_paths[triple[2]]
                        wordlist=package_root/'wordlists'/'english.js'
                        require(not wordlist.is_symlink() and wordlist.resolve().is_relative_to(package_root)
                                and wordlist.is_file() and digest(wordlist.read_bytes())==BIP39_ENGLISH_SHA256,
                                'required bip39 English published file identity mismatch')
                    found_imports.add(triple)
                if 'npmPackage' in dep:
                    pkg=dep['npmPackage']
                    require(isinstance(pkg,str) and pkg.removeprefix('npm:') in ids and bool(outgoing),'npm dependency lacks resolved graph edge')
                    pk=pkg.removeprefix('npm:')
                    require(all(modules[resolve(t)].get('kind')=='npm' and modules[resolve(t)].get('npmPackage','').removeprefix('npm:')==pk for t in outgoing),'npm dependency identity disagrees with resolved module')
                    seeds.add(pk)
            if 'typesDependency' in mod:
                td=mod['typesDependency']
                require(isinstance(td,dict) and 'dependency' in td,'unsupported module type dependency')
                pending.extend(targets(td['dependency']))
        closure=set(); pending=list(seeds)
        while pending:
            pkg=pending.pop()
            if pkg in closure: continue
            closure.add(pkg); pending.extend(edges[pkg]-closure)
        trial07.verify_packages(closure,package_paths,metadata)
        require(found_imports==required,'required original import evidence missing: '+entry)
        if any(pkg==TON_RESOLVED_ID for _,_,pkg in required):
            require(TON_RESOLVED_ID in seeds and TON_RESOLVED_ID in closure and
                    edges[TON_RESOLVED_ID]&{'zod@4.6.6'}=={'zod@4.6.6'} and
                    'zod@4.6.6' in closure,'entry TON/Zod relation absent: '+entry)
            ton_entries_proven.add(entry)
        if jsr_type and jsr_type['source'] in visited:
            require(jsr_type['resolved'] in visited and jsr_type['npmPackage'].removeprefix('npm:') in seeds & closure,
                    'JSR declaration type target not reached')
            print(json.dumps(dict(jsr_type,stage='jsr_type_edge',result='PASS'),sort_keys=True))
        if entry==_ORDER_ENTRY:
            require(len(modules)==5 and visited==code_visited==set(modules) and not entry_jsr and
                    seeds=={_ADMIN_CORE,_ORDER_SUPA} and sorted(closure)==pair['closure'] and
                    len(pair['requests'])==2 and set(pair['packages'])<=closure,'order code reachability')
            print(json.dumps(dict(pair,result='PASS',traversal_nodes=5,source_edges=2),
                             sort_keys=True),flush=True)
        elif pair is not None:
            require(len(modules)==10 and visited==code_visited==set(modules) and
                    _ADMIN_CORE in seeds and set(pair['packages'])<=closure,'admin complete graph reachability')
            print(json.dumps(dict(pair,result='PASS',traversal_nodes=len(modules),source_edges=len(pair['requests'])),
                             sort_keys=True),flush=True)
        snapshots.update(ids); reached.update(closure); jsr_reached.update(entry_jsr)
        ton_snapshot.update(ton_here); ton_reached.update(ton_here&closure)
        print(json.dumps({'entry':entry,'npm_snapshot':sorted(ids),'npm_graph_seeds':sorted(seeds),'npm_entry_reachable':sorted(closure),'npm_snapshot_only':sorted(ids-closure),'jsr_entry_reachable':sorted(entry_jsr),'module_count':len(modules),'entry_reachable_module_count':len(visited),'entry_code_reachable_module_count':len(code_visited),'required_original_imports_proven':sorted(found_imports)},separators=(',',':')))
    require(bool(ton_snapshot) and bool(ton_reached) and 'zod@4.6.6' in reached,'TON -> Zod entry-reachable relation not observed')
    require(len(ton_entries_proven)==5,'five exact TON entry reachability proofs required')
    if '_policy' in metadata:
        require('@supabase/functions-js@2.120.1' in jsr_reached,'required JSR type module not observed')
        require('@supabase/supabase-js@2.118.0' in reached and '@supabase/supabase-js@2.49.1' in reached,'both exact Supabase versions required')
    # Frozen checks plus actual graph parsing qualify resolution; this is not
    # proof of runtime execution/imports or independent hashing of all tarballs.
    print(json.dumps({'stage':'edge_graph_receipt','entries':61,'npm_snapshot':{k:g['npm'][k]['integrity'] for k in sorted(snapshots)},'npm_entry_reachable':{k:g['npm'][k]['integrity'] for k in sorted(reached)},'npm_snapshot_only':sorted(snapshots-reached),'npm_not_in_snapshot':sorted(set(g['npm'])-snapshots),'jsr_entry_reachable':{k:g['jsr'][k]['integrity'] for k in sorted(jsr_reached)},'jsr_not_entry_reachable':sorted(set(g['jsr'])-jsr_reached),'ton_zod_entry_reachable':['zod@4.6.6'],'ton_exact_entries_proven':sorted(ton_entries_proven),'official_range':metadata['@ton/ton']['zod_range'],'reachability_semantics':'required original import anchors and targets reachable by code only; wider closure includes code/types plus npm snapshot transitive edges; not runtime execution','graph_adopted':False,'publisher_bytes_verified_in_actual_trial':('_policy' in metadata)},sort_keys=True))

# REVIEW ONLY: additional prerequisite after successful business graph receipt.
# The actual runner must prove the same fixed runtime, lock bytes, clean source
# and cache before/after these info calls and the subsequent offline SDK run.
# This comparison is not wired into the historic 06 executable control.
def rpc_fixture_graph_receipt(q,cache,graphs,proposal,contract,fixture_path,fixture_info,metadata):
    expected=edge_list(q,contract)
    d,graph_sha256=read_graph(fixture_info)
    require(fixture_path.resolve().is_relative_to(q.resolve()) and d.get('roots')==[fixture_path.resolve().as_uri()],'fixture root mismatch')
    fe,fp=trial07.check_snapshot(d,q,cache,metadata)
    require(fe.get(TON_RESOLVED_ID)==TON_REQUIRED_EDGES,'fixture TON required edge missing')
    fc=trial07.closure(fe,{TON_RESOLVED_ID})
    trial07.verify_packages(fc,fp,metadata)
    count=0; differences=[]
    for i,entry in enumerate(expected):
        if not any(k==TON_RESOLVED_ID for _,_,k in entry_required_imports(entry)): continue
        business,_=read_graph(graphs/f'{i:02d}.json')
        require(business.get('roots')==[(q/entry).resolve().as_uri()],'fixture comparison business root mismatch')
        be,bp=trial07.check_snapshot(business,q,cache,metadata)
        require(be.get(TON_RESOLVED_ID)==TON_REQUIRED_EDGES,'business TON required edge missing')
        bc=trial07.closure(be,{TON_RESOLVED_ID})
        trial07.verify_packages(bc,bp,metadata)
        require(fc==bc and all(fe[k]==be[k] and fp[k]==bp[k] for k in fc),'fixture and business frozen package instances or dependency edges differ')
        differences.append({'entry':entry,'business_snapshot_only':sorted(set(be)-set(fe)),'fixture_snapshot_only':sorted(set(fe)-set(be))})
        count+=1
    require(count==5,'fixture requires five business TON graph comparisons')
    mods=d.get('modules');require(isinstance(mods,list),'fixture module graph absent')
    byspec={}; positions={}
    for position,mod in enumerate(mods,1):
        register_graph_module(mod,byspec,positions,entry='SDK_FIXTURE',entry_number=None,
                              graph_sha256=graph_sha256,position=position,
                              module_count=len(mods),approved_npm=set(fe))
    require(all(k.startswith(('file:','npm:','node:')) for k in byspec),'unapproved fixture module scheme')
    for k in byspec:
        if k.startswith('file:'):
            path=Path(urllib.parse.unquote(urllib.parse.urlsplit(k).path)).resolve()
            require(path.is_relative_to(q.resolve()) or path.is_relative_to(cache.resolve()),'fixture module outside source/cache')
    redirects=d.get('redirects',{});require(isinstance(redirects,dict),'fixture redirects schema')
    expected_imports={'npm:@ton/ton@16.3.0':TON_RESOLVED_ID,'npm:@ton/core@0.63.1':'@ton/core@0.63.1_@ton+crypto@3.3.0','npm:@ton/crypto@3.3.0':'@ton/crypto@3.3.0','npm:@scure/bip39@2.4.0':'@scure/bip39@2.4.0','npm:@scure/bip39@2.4.0/wordlists/english.js':'@scure/bip39@2.4.0','npm:qrcode@1.5.4':'qrcode@1.5.4','npm:@supabase/supabase-js@2.49.1':'@supabase/supabase-js@2.49.1'}
    found=set();root=d['roots'][0];require(root in byspec,'fixture root module absent')
    for dep in byspec[root].get('dependencies',[]):
        lit=dep.get('specifier')
        if lit not in expected_imports:continue
        code=dep.get('code')
        require(isinstance(code,dict) and isinstance(code.get('specifier'),str) and not code.get('error'),'fixture required import lacks code edge')
        target=code['specifier'];seen=set()
        while target in redirects:
            require(target not in seen,'fixture redirect cycle');seen.add(target);target=redirects[target]
        actual=byspec.get(target,{})
        require(actual.get('kind')=='npm' and actual.get('npmPackage','').removeprefix('npm:')==expected_imports[lit],'fixture required import resolves different package')
        if lit.endswith('/wordlists/english.js'):
            require(target.removeprefix('npm:').removeprefix('/')==BIP39_ENGLISH_SPEC,'fixture English wordlist subpath')
        found.add(lit)
    require(found==set(expected_imports),'fixture required direct imports missing')
    all_closure=trial07.closure(fe,set(expected_imports.values()))
    trial07.verify_packages(all_closure,fp,metadata)
    wordlist=fp['@scure/bip39@2.4.0']/'wordlists'/'english.js'
    require(wordlist.is_file() and digest(wordlist.read_bytes())==BIP39_ENGLISH_SHA256,'fixture English published identity')
    return {'fixture_same_TON_closure_and_paths':True,'business_TON_entries_compared':count,'ton_transitive_count':len(fc),
            'snapshot_only_differences_bound_to_approved_graph':differences,'required_fixture_code_imports':sorted(found),'runtime_execution_proven':False,'graph_adopted':False}

# Scratch-only trial materialization and final byte comparison. No business source changed.
def prepare_trial(q,ctrl,binding):
    lock_bytes(q,binding)
    policy=json.loads((ctrl/'edge-07-policy.json').read_text())
    for n,h in policy['files'].items():require(digest((ctrl/n).read_bytes())==h,'bound trial config/lock file')
    base=q/'supabase/functions'
    require(not (base/'package.json').exists() and not (base/'w08-edge-07-fixtures.mjs').exists(),'unexpected original trial paths')
    for src,dest in [('edge-07-trial.lock.json','deno.lock'),('edge-07-deno.json','deno.json'),('edge-07-package.json','package.json'),('edge-07-fixtures.mjs','w08-edge-07-fixtures.mjs')]:
        out=base/dest;require(not out.is_symlink(),'trial destination symlink');out.write_bytes((ctrl/src).read_bytes())
    trial07.lock_consistency(policy,json.loads((base/'deno.lock').read_bytes()))

def check_trial(q,ctrl,original,binding):
    base=q/'supabase/functions';policy=json.loads((ctrl/'edge-07-policy.json').read_text())
    for src,dest in [('edge-07-trial.lock.json','deno.lock'),('edge-07-deno.json','deno.json'),('edge-07-package.json','package.json'),('edge-07-fixtures.mjs','w08-edge-07-fixtures.mjs')]:
        require((base/dest).is_file() and not (base/dest).is_symlink() and (base/dest).read_bytes()==(ctrl/src).read_bytes(),'trial lock/config/fixture drift')
    # Original bytes retained in clean and original workspace paths unchanged.
    lock_bytes(original,binding)
    for f in ('package.json','package-lock.json','deno.lock'):
        require((q/f).read_bytes()==(original/f).read_bytes(),'root lock/config drift')
    # Validate all original source files except the two explicitly substituted
    # Edge files. Ignore only generated node_modules directories of the trial.
    for root,dirs,files in os.walk(original):
        for f in files:
            source=Path(root)/f;rel=source.relative_to(original)
            if rel.as_posix() in ('supabase/functions/deno.json','supabase/functions/deno.lock'):continue
            target=q/rel;require(target.is_file() and not target.is_symlink() and target.read_bytes()==source.read_bytes(),'trial business source drift')
    expected={p.relative_to(original).as_posix() for p in original.rglob('*') if p.is_file()}|{'supabase/functions/package.json','supabase/functions/w08-edge-07-fixtures.mjs'}
    for root,dirs,files in os.walk(q,followlinks=False):
        for n in list(dirs):
            p=Path(root)/n
            if n=='node_modules' and p==base/'node_modules':dirs.remove(n);continue
            require(not p.is_symlink() and n not in ('.git','dist','node_modules'),'unexpected trial directory')
        for f in files:require((Path(root)/f).relative_to(q).as_posix() in expected,'unexpected trial file')
    print('W08_07_TRIAL_DIFF_ONLY_VERIFIED')

# Permission qualification is read-only; never execute a command as the
# target through its own sudo and never alter sudoers to obtain a PASS.
def sudo_listing_state(result, user, hosts, *, privileged_listing=False):
    """Canonical C-locale listing only. Unknown/contradictory output is HOLD."""
    if result.returncode not in (0,1): return 'QUERY_ERROR'
    if len(result.stdout)+len(result.stderr)>32768: return 'QUERY_ERROR'
    try: out,err=result.stdout.decode('ascii'),result.stderr.decode('ascii')
    except UnicodeDecodeError: return 'QUERY_ERROR'
    # No additional warnings or lines may be mistaken for an explicit denial.
    denied={f'User {user} is not allowed to run sudo on {h}.' for h in hosts}
    if result.returncode==1:
        if (not err and out.rstrip('\n') in denied) or (not out and err.rstrip('\n') in denied):
            return 'DENIED'
        return 'QUERY_ERROR'
    # In the fixed privileged, command-free listing mode, sudoers 1.9.15p5
    # display_privs() reports zero matching privileges on stdout and returns
    # true; sudo policy_list() exits 0 for a successfully completed listing.
    # Only the exact temporary subject's single canonical denial line qualifies.
    # This exception is not a generic interpretation of sudo exit status.
    if privileged_listing and user=='w08stagea' and not err and out in {line+'\n' for line in denied}:
        return 'DENIED'
    # Otherwise require the exact authorization header and a policy entry;
    # empty, contradictory or unfamiliar output is not a denial.
    if err: return 'QUERY_ERROR'
    lines=out.splitlines()
    if any(line.strip() in denied for line in lines): return 'QUERY_ERROR'
    headings={f'User {user} may run the following commands on {h}:' for h in hosts}
    positions=[i for i,line in enumerate(lines) if line in headings]
    if len(positions)!=1: return 'QUERY_ERROR'
    if not any(re.match(r'^\s+\([^)]+\)\s+\S',line) for line in lines[positions[0]+1:]):
        return 'QUERY_ERROR'
    return 'AUTHORIZED'

def sudo_listing_reason(result, user, hosts, state):
    """Fixed, redacted diagnostic only; never used for qualification."""
    if state=='DENIED': return 'EXPLICIT_DENIAL_LIST_SUCCESS' if result.returncode==0 else 'EXPLICIT_DENIAL'
    if state=='AUTHORIZED': return 'RECOGNIZED_AUTHORIZATION'
    if result.returncode not in (0,1): return 'UNEXPECTED_EXIT_CODE'
    if len(result.stdout)+len(result.stderr)>32768: return 'OUTPUT_LIMIT_EXCEEDED'
    try: out,err=result.stdout.decode('ascii'),result.stderr.decode('ascii')
    except UnicodeDecodeError: return 'NON_ASCII_OUTPUT'
    denied={f'User {user} is not allowed to run sudo on {h}.' for h in hosts}
    headings={f'User {user} may run the following commands on {h}:' for h in hosts}
    # Exact whole-stream denial is distinct from an embedded denial line.
    if (not err and out.rstrip('\n') in denied) or (not out and err.rstrip('\n') in denied):
        return 'DENIAL_EXIT_CODE_CONFLICT'
    if out and err: return 'MIXED_OUTPUT'
    lines=(out or err).splitlines()
    denial_lines=[line.strip() for line in lines
                  if re.fullmatch(r'User \S+ is not allowed to run sudo on \S+\.',line.strip())]
    if denial_lines:
        if len(lines)!=1: return 'MIXED_OUTPUT'
        if denial_lines[0] not in denied: return 'IDENTITY_MISMATCH'
        return 'NONCANONICAL_DENIAL'
    if any(re.fullmatch(r'User \S+ may run the following commands on \S+:',line.strip())
           and line.strip() not in headings for line in lines):
        return 'IDENTITY_MISMATCH'
    if result.returncode==0:
        if err: return 'UNEXPECTED_STDERR'
        count=sum(line in headings for line in lines)
        if count==0: return 'AUTH_HEADER_MISSING'
        if count>1: return 'AUTH_HEADER_DUPLICATE'
        return 'AUTH_ENTRY_UNRECOGNIZED'
    return 'UNKNOWN_FORMAT'

def query_sudo_listing(user, hosts):
    # Privileged controller lists the target's policy, not target execution.
    # C locale and clean PATH distinguish a canonical refusal from a failure
    # to query policy, without leaking arbitrary policy text to public logs.
    env={'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','LC_ALL':'C','LANG':'C'}
    argv=['/usr/bin/sudo','-n','-u','root','--','/usr/bin/env','-i',
          'LC_ALL=C','LANG=C','PATH=/usr/sbin:/usr/bin:/sbin:/bin',
          '/usr/bin/sudo','-n','-l','-U',user]
    try:
        result=subprocess.run(argv,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=12,check=False)
    except (OSError,subprocess.TimeoutExpired) as ex:
        print(json.dumps({'stage':'uid_sudo_policy','subject':user,'state':'QUERY_ERROR','error':type(ex).__name__,
            'reason_code':'QUERY_TIMEOUT' if isinstance(ex,subprocess.TimeoutExpired) else 'QUERY_OS_ERROR'},sort_keys=True),flush=True)
        return 'QUERY_ERROR'
    state=sudo_listing_state(result,user,hosts,privileged_listing=True)
    # Public receipt contains classification, exit status and byte identity,
    # not raw sudoers policy, host paths or potentially sensitive errors.
    print(json.dumps({'stage':'uid_sudo_policy','subject':user,'state':state,'exit_code':result.returncode,
        'reason_code':sudo_listing_reason(result,user,hosts,state),
        'stdout_bytes':len(result.stdout),'stderr_bytes':len(result.stderr),
        'stdout_sha256':digest(result.stdout),'stderr_sha256':digest(result.stderr)},sort_keys=True),flush=True)
    return state

def qualify_temp_uid(user, expected_uid):
    import pwd, grp, socket
    require(user=='w08stagea' and expected_uid.isascii() and expected_uid.isdecimal(),'exact temporary identity')
    uid=int(expected_uid)
    account=pwd.getpwnam(user)
    require(uid>0 and uid!=os.getuid() and account.pw_uid==uid and account.pw_gid>0,'nonprivileged separate UID/GID')
    group=grp.getgrgid(account.pw_gid)
    require(group.gr_name==user and set(os.getgrouplist(user,account.pw_gid))=={account.pw_gid},'dedicated private group only')
    require(account.pw_shell=='/usr/sbin/nologin','temporary login shell')
    host=socket.gethostname()
    require(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]{0,252}',host) is not None,'known local host identity')
    hosts={host,host.split('.')[0]}
    # Positive control: a known root policy must be listable. No sudo
    # command is executed by either subject. Only exact target denial passes.
    require(query_sudo_listing('root',hosts)=='AUTHORIZED','sudo policy observer positive control failed')
    state=query_sudo_listing(user,hosts)
    require(state=='DENIED','temporary UID sudo policy '+state)
    print(json.dumps({'stage':'uid_qualification','state':'PASS_EXPLICIT_DENIAL','uid':uid,
                      'private_group_only':True,'login_disabled':True},sort_keys=True),flush=True)

def main():
    args=sys.argv[1:]
    if len(args)==2 and args[0].endswith(".zip"): print(json.dumps(verify(Path(args[0]),json.loads(Path(args[1]).read_text())),sort_keys=True));return
    cmd,*a=args
    if cmd=='bind' and len(a)==2:bind_event(Path(a[0]),json.loads(Path(a[1]).read_text()),os.environ)
    elif cmd=='clean' and len(a)==2:print('clean source manifest',clean_source(Path(a[0]),Path(a[1])))
    elif cmd=='locks' and len(a)==2:lock_bytes(Path(a[0]),json.loads(Path(a[1]).read_text()))
    elif cmd=='entries' and len(a)==2:print('\n'.join(edge_list(Path(a[0]),json.loads(Path(a[1]).read_text()))))
    elif cmd=='tools' and len(a)==2:acquire_tools(Path(a[0]),json.loads(Path(a[1]).read_text()))
    elif cmd=='uid-gate' and len(a)==2:qualify_temp_uid(a[0],a[1])
    elif cmd=='proxy' and len(a)==1:serve_proxy(int(a[0]))
    elif cmd=='metadata' and len(a)==2:registry_metadata(Path(a[0]),Path(a[1]))
    elif cmd=='prepare-trial' and len(a)==3:prepare_trial(Path(a[0]),Path(a[1]),json.loads(Path(a[2]).read_text()))
    elif cmd=='check-trial' and len(a)==4:check_trial(Path(a[0]),Path(a[1]),Path(a[2]),json.loads(Path(a[3]).read_text()))
    elif cmd=='acquire-trial' and len(a)==4:trial07.acquire(*map(Path,a))
    elif cmd=='graph-trial' and len(a)==9:
        q,cache,graphs,proposal=map(Path,a[:4]); binding=json.loads(Path(a[4]).read_text())
        ctx=trial07.context(Path(a[5]),proposal,Path(a[6]))
        graph_receipt(q,cache,graphs,proposal,binding,ctx)
        print(json.dumps(rpc_fixture_graph_receipt(q,cache,graphs,proposal,binding,Path(a[7]),Path(a[8]),ctx),sort_keys=True))
    else:raise ValueError('invalid Stage A helper invocation')
if __name__=='__main__':
    try: main()
    except (ValueError,KeyError,OSError,zipfile.BadZipFile,subprocess.CalledProcessError) as ex:
        if isinstance(ex,OSError): raise SystemExit('HOLD: official I/O or environment failure: '+type(ex).__name__)
        raise SystemExit('HOLD: '+str(ex))
