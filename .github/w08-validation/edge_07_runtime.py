"""07 isolated trial; no execution/import of acquired packages. Controller checks frozen evidence."""
import base64, hashlib, io, json, re, subprocess, tarfile, urllib.parse, urllib.request, ssl
from pathlib import Path, PurePosixPath
from concurrent.futures import ThreadPoolExecutor

def need(ok,msg):
    if not ok: raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def sha_file(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
def name(k):return k.split('_@',1)[0].rsplit('@',1)[0]
def version(k):return k.split('_@',1)[0].rsplit('@',1)[1]
def closure(edges,seeds):
    result=set(); todo=list(seeds)
    while todo:
        k=todo.pop()
        if k in result:continue
        need(k in edges,'missing reachable dependency')
        result.add(k);todo.extend(set(edges[k])-result)
    return result
def lock_consistency(policy,lock):
    need(set(policy['npm'])==set(lock['npm']) and policy['jsr']==lock['jsr'],'policy/lock record set mismatch')
    byname={}
    for k in lock['npm']:byname.setdefault(name(k),[]).append(k)
    for k,v in policy['npm'].items():
        need((v['name'],v['version'])==(name(k),version(k)) and v['integrity']==lock['npm'][k]['integrity'],'policy/lock version or SRI mismatch')
        edges=[]
        for d in lock['npm'][k].get('dependencies',[]):
            if d in lock['npm']: edges.append(d)
            else:
                need(len(byname.get(d,[]))==1,'ambiguous lock edge')
                edges.append(byname[d][0])
        need(sorted(edges)==sorted(v['edges']),'policy/lock dependency edge mismatch')
    return True

def get_bytes(url,host,limit):
    # Restricted UID with the original allowlisted HTTPS proxy; redirects fail closed.
    def check(u):
        p=urllib.parse.urlsplit(u)
        need(p.scheme=='https' and p.hostname==host and p.port in (None,443) and not p.username and not p.password and not p.fragment,'unexpected official origin')
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*a,**kw):raise ValueError('unexpected official redirect')
    check(url); op=urllib.request.build_opener(NoRedirect(),urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    with op.open(urllib.request.Request(url,headers={'User-Agent':'Freegment-W08-trial-07'}),timeout=30) as r:
        check(r.geturl()); b=r.read(limit+1);need(len(b)<=limit,'official bytes limit');return b

def published_files(data):
    # Read archive bytes only. Never extract or execute package scripts.
    files={}; roots=set(); total=0
    with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as t:
        for item in t:
            p=PurePosixPath(item.name)
            need(not p.is_absolute() and '..' not in p.parts and '\\' not in item.name and bool(p.parts),'unsafe npm member')
            roots.add(p.parts[0])
            if item.isdir():continue
            need(item.isfile() and len(p.parts)>1,'nonregular npm member')
            key=PurePosixPath(*p.parts[1:]).as_posix()
            need(key not in files and item.size<=64_000_000,'duplicate or oversized npm member')
            total+=item.size; need(total<=160_000_000 and len(files)<=40000,'npm expansion cap')
            b=t.extractfile(item).read();need(len(b)==item.size,'npm short member')
            files[key]={'sha256':sha(b),'size':len(b)}
            if key=='package.json':manifest=json.loads(b)
    need(len(roots)==1 and 'package.json' in files,'npm manifest root')
    return manifest,files

def declared_ranges(key,manifest,row,policy):
    required={**manifest.get('dependencies',{}),**manifest.get('optionalDependencies',{})}
    peer=manifest.get('peerDependencies',{})
    need(not any(x in required and required[x]!=v for x,v in peer.items()),'overlapping declared conflict')
    declared={**required,**peer}
    targets={}
    for k in row['edges']:
        need(name(k) not in targets and k in policy['npm'],'duplicate/missing target')
        targets[name(k)]=k
    need(set(targets)<=set(declared),'undeclared edge')
    missing=set(declared)-set(targets)
    # Only publisher-declared optional peers can be omitted, exactly as frozen graph says.
    need(all(n in peer and n not in required and manifest.get('peerDependenciesMeta',{}).get(n,{}).get('optional') is True for n in missing),'required declared dependency missing')
    comparisons=[]
    for n,k in targets.items():
        r=declared[n]
        x=(key==policy['exception']['parent'] and k==policy['exception']['dependency'] and r==policy['official_range'])
        comparisons.append([version(k),r,x])
    return comparisons, sorted(missing)

def acquire(policy_path,lock_path,output,semver):
    policy=json.loads(policy_path.read_text()); lock=json.loads(lock_path.read_text());lock_consistency(policy,lock)
    need(policy['purpose']=='ONE_TRIAL_ONLY_NOT_ADOPTION' and policy['batch']=='W08-159-R4-STAGE-A-20270101-14','trial policy identity')
    def one(pair):
        key,row=pair; n=row['name']; v=row['version']
        meta=get_bytes('https://registry.npmjs.org/'+urllib.parse.quote(n,safe='')+'/'+v,'registry.npmjs.org',2_000_000)
        m=json.loads(meta)
        need((m['name'],m['version'])==(n,v) and m['dist']['integrity']==row['integrity'] and m['dist']['tarball']==row['tarball'],'official publication identity or integrity mismatch')
        data=get_bytes(row['tarball'],'registry.npmjs.org',32_000_000)
        actual='sha512-'+base64.b64encode(hashlib.sha512(data).digest()).decode()
        need(actual==row['integrity'] and (row['previous_release_sha256'] is None or sha(data)==row['previous_release_sha256']),'published tarball byte mismatch')
        manifest,files=published_files(data)
        need((manifest['name'],manifest['version'])==(n,v),'published manifest identity')
        for field in ('dependencies','peerDependencies','optionalDependencies','peerDependenciesMeta'):
            need(m.get(field,{})==manifest.get(field,{}),'registry versus published manifest edge discrepancy')
        req,missing=declared_ranges(key,manifest,row,policy)
        return key,{'tarball_sha256':sha(data),'verified_integrity':actual,'compressed_bytes':len(data),'manifest_sha256':files['package.json']['sha256'],'files':files,'omitted_publisher_optional_peers':missing,'ranges':req,'origin':row['origin']}
    with ThreadPoolExecutor(max_workers=6) as e:
        results=dict(e.map(one,sorted(policy['npm'].items())))
    comparisons=[r for x in results.values() for r in x['ranges']]
    # Exactly one official range is false and it must be the bound TON child test.
    need(sum(e for _,_,e in comparisons)==1,'unexpected override count')
    script='const s=require(process.argv[1]);const a=JSON.parse(require("node:fs").readFileSync(0,"utf8"));if(a.some(([v,r,e])=>!s.validRange(r)||s.satisfies(v,r)===e))process.exit(1);'
    subprocess.run(['node','-e',script,str(semver)],input=json.dumps(comparisons),text=True,check=True,timeout=20)
    jsr={}
    for k,row in policy['jsr'].items():
        n,v=k.rsplit('@',1); url=f'https://jsr.io/{n}/{v}_meta.json'
        body=get_bytes(url,'jsr.io',4_000_000)
        need(sha(body)==row['integrity'],'JSR version manifest integrity mismatch')
        m=json.loads(body);need(isinstance(m.get('manifest'),dict),'JSR official manifest schema')
        jsr[k]={'metadata_sha256':sha(body),'manifest':m['manifest'],'origin':'https://jsr.io/'}
    data={'lock_sha256':sha_file(lock_path),'policy_sha256':sha_file(policy_path),'npm':results,'jsr':jsr,
          '@ton/ton':{'zod_range':policy['official_range']},'official_range_pass':False,'trial_only':True}
    output.write_text(json.dumps(data,sort_keys=True)+'\n')
    print(json.dumps({'stage':'official_trial_bytes','verified_npm':len(results),'verified_jsr_meta':len(jsr),'official_range':'FAIL_RETAINED','trial_only':True,'npm_compressed_bytes':sum(x['compressed_bytes'] for x in results.values())}))

def context(policy_path,lock_path,receipt_path):
    policy=json.loads(policy_path.read_text());lock=json.loads(lock_path.read_text());receipt=json.loads(receipt_path.read_text())
    lock_consistency(policy,lock)
    need(receipt['policy_sha256']==sha_file(policy_path) and receipt['lock_sha256']==sha_file(lock_path),'receipt pin mismatch')
    need(set(receipt['npm'])==set(policy['npm']) and set(receipt['jsr'])==set(policy['jsr']),'receipt record set')
    need(receipt['official_range_pass'] is False and receipt['trial_only'] is True,'trial exception scope')
    for k,v in receipt['npm'].items():
        p=policy['npm'][k];need(v['verified_integrity']==p['integrity'] and v['origin']==p['origin'],'receipt origin/SRI')
        need(p['previous_release_sha256'] is None or p['previous_release_sha256']==v['tarball_sha256'],'receipt prior release SHA mismatch')
    receipt['_policy']=policy
    receipt['_verified_paths']={}
    return receipt

def check_snapshot(d,q,cache,ctx):
    pkgs=d.get('npmPackages');need(isinstance(pkgs,dict),'npm snapshot missing')
    if '_policy' in ctx:need(d.get('version')==1,'unexpected Deno info schema')
    policy=ctx.get('_policy',{}).get('npm')
    edges={};paths={}
    for raw,v in pkgs.items():
        k=raw.removeprefix('npm:');need(k not in edges,'duplicate snapshot ID')
        ds=v.get('dependencies');need(isinstance(ds,list) and all(isinstance(x,str) for x in ds),'dependency ID schema')
        ds=[x.removeprefix('npm:') for x in ds];need(len(ds)==len(set(ds)),'duplicate edge')
        if policy is not None:
            need(k in policy and sorted(ds)==sorted(policy[k]['edges']),'unbound actual dependency ID or edge')
            need(v.get('registryUrl','').rstrip('/')==policy[k]['origin'].rstrip('/'),'actual registry origin mismatch')
        edges[k]=set(ds)
        rawpath=v.get('localPath')
        # Deno can disclose prospective paths for packages unrelated to this root.
        if rawpath is not None:
            need(isinstance(rawpath,str),'local package path schema')
            p=Path(rawpath).resolve()
            need(p.is_relative_to(cache.resolve()) or (p.is_relative_to(q.resolve()) and 'node_modules' in p.relative_to(q.resolve()).parts),'package outside isolated source/cache')
            paths[k]=p
    need(all(v<=set(edges) for v in edges.values()),'snapshot missing edge target')
    return edges,paths

def verify_packages(ids,paths,ctx):
    for k in sorted(ids):
        need(k in paths,'reachable package path absent')
        p=paths[k];need(p.is_dir() and (p/'package.json').is_file(),'reachable package physical files absent')
        m=json.loads((p/'package.json').read_bytes());need((m['name'],m['version'])==(name(k),version(k)),'reachable npm manifest identity')
        if '_policy' not in ctx:continue
        prev=ctx['_verified_paths'].get(k)
        if prev is not None:need(prev==str(p),'reachable package instance path drift');continue
        evidence=ctx['npm'][k]
        for rel,row in evidence['files'].items():
            f=p/rel
            need(f.is_file() and not f.is_symlink() and f.resolve().is_relative_to(p),'missing or nonregular official package file')
            need(f.stat().st_size==row['size'] and sha_file(f)==row['sha256'],'actual cached package bytes differ from official release')
        # Any unexplained file inside the actual package root fails. Deno normally
        # places its resolver metadata and dependency sibling links outside it.
        actual={f.relative_to(p).as_posix() for f in p.rglob('*') if f.is_file() or f.is_symlink()}
        need(actual==set(evidence['files']),'unexpected files inside actual package root')
        ctx['_verified_paths'][k]=str(p)

def _jsr_cache_bytes(cache, local, relative):
    # Walk the exact DENO_DIR path without following any link, including ancestors.
    import os, stat
    path=cache/relative
    need(cache.is_absolute() and cache.anchor=='/' and '..' not in cache.parts and
         local==str(path),'JSR selected cache path')
    flags=os.O_PATH|os.O_DIRECTORY|os.O_NOFOLLOW
    directory=os.open('/',flags)
    try:
        for part in path.parts[1:-1]:
            child=os.open(part,flags,dir_fd=directory)
            os.close(directory)
            directory=child
        fd=os.open(path.name,os.O_RDONLY|os.O_NONBLOCK|os.O_NOFOLLOW,dir_fd=directory)
    finally:
        os.close(directory)
    with os.fdopen(fd,'rb') as stream:
        st=os.fstat(fd)
        need(stat.S_ISREG(st.st_mode) and st.st_nlink==1,'JSR regular single-link file')
        data=stream.read()
        after=os.fstat(fd)
        need(len(data)==st.st_size==after.st_size and st.st_ctime_ns==after.st_ctime_ns,'JSR cache changed')
        return data

def _jsr_cache_metadata(payload, expected_url):
    def unique(pairs):
        result=dict(pairs)
        need(len(pairs)==len(result),'JSR duplicate JSON field')
        return result
    def unsigned(token):
        need(token.isdecimal() and len(token)<=20 and int(token)<2**64,'JSR time')
        return int(token)
    # Deno 2.9.9 GlobalHttpCache::set writes a single UTF-8 record up to EOF.
    text=payload.decode('utf-8')
    obj,end=json.JSONDecoder(object_pairs_hook=unique,parse_int=unsigned,
                             parse_constant=unsigned,parse_float=unsigned).raw_decode(text)
    need(end==len(text) and '\r' not in text and isinstance(obj,dict) and
         set(obj)=={'headers','url','time'} and obj['url']==expected_url and
         type(obj['time']) is int and isinstance(obj['headers'],dict),'JSR cache record')
    for k,v in obj['headers'].items():
        need(isinstance(v,str) and k.lower() not in ('location','x-deno-not-found'),'JSR cached response type')
        k.encode('utf-8'); v.encode('utf-8')  # reject unpaired surrogate escapes

def verify_jsr(mod,key,ctx,cache):
    if '_policy' not in ctx:return
    package='@supabase/functions-js@2.120.1'
    file='/src/edge-runtime.d.ts'
    path='/@supabase/functions-js/2.120.1'+file
    url='https://jsr.io'+path
    relative='remote/https/jsr.io/'+sha(path.encode('ascii'))
    report={'stage':'jsr_selected_file','expected_path':path,'cache_relative':relative,
            'expected_bytes':None,'expected_sha256':None,'container_bytes':None,'container_sha256':None,
            'body_bytes':None,'body_sha256':None,'result':'FAIL'}
    step='manifest_identity'
    try:
        need(key==package and set(ctx['_policy']['jsr'])==set(ctx['jsr'])=={key},step)
        evidence=ctx['jsr'][key]
        integrity=ctx['_policy']['jsr'][key]['integrity']
        need(evidence['origin']=='https://jsr.io/' and re.fullmatch('[0-9a-f]{64}',integrity)
             and evidence['metadata_sha256']==integrity,step)
        row=evidence['manifest'][file]
        size,checksum=row['size'],row['checksum']
        need(type(size) is int and size>=0 and checksum.startswith('sha256-'),step)
        digest=checksum[7:]
        if not re.fullmatch('[0-9a-f]{64}',digest):
            decoded=base64.b64decode(digest,validate=True)
            need(len(decoded)==32 and base64.b64encode(decoded).decode()==digest,step)
            digest=decoded.hex()
        report.update(expected_bytes=size,expected_sha256=digest)
        step='resolved_url'
        need(mod['specifier']==url,step)
        step='cache_path'
        data=_jsr_cache_bytes(cache,mod.get('local'),relative)
        report.update(container_bytes=len(data),container_sha256=sha(data))
        # Split at the final LF like deno_cache_dir. No text conversion of
        # the body and no fallback to the container or a manifest-sized slice.
        step='cache_boundary'
        marker=b'// denoCacheMetadata='
        body,lf,tail=data.rpartition(b'\n')
        need(lf and tail.startswith(marker) and data.count(b'\n'+marker)==1,step)
        report.update(body_bytes=len(body),body_sha256=sha(body))
        step='cache_record'
        _jsr_cache_metadata(tail[len(marker):],url)
        step='body_length'
        need(report['body_bytes']==size,step)
        step='body_sha256'
        need(report['body_sha256']==digest,step)
    except Exception:
        print(json.dumps(dict(report,reason=step),sort_keys=True),flush=True)
        raise ValueError('JSR selected file verification failed: '+step) from None
    report['result']='PASS'
    print(json.dumps(report,sort_keys=True),flush=True)
