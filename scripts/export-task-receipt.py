"""Local, opt-in sanitised metadata export. No network or transcript capture."""
import argparse, datetime, hashlib, json, os, pathlib, re, stat, subprocess, tempfile
PROJECT = 'PsychSift'
REPOSITORY = 'BigSimmo/PsychSift'
FIELDS = {'task_id','title','status','lifecycle','blocker','next_action','evidence','last_verified','source_reference','source_revision','dependencies','sanitised'}
STATUSES = {'In progress','Blocked','Needs you','Paused','Completed','Cancelled'}
def parse_timestamp(value, label='Verification time'):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f'{label} must be a past timezone-aware timestamp')
    normalized = value[:-1] + '+00:00' if value.endswith(('Z', 'z')) else value
    stamp = datetime.datetime.fromisoformat(normalized)
    if stamp.tzinfo is None:
        raise ValueError(f'{label} must be timezone-aware')
    return stamp
def read_input(path_value):
    source = pathlib.Path(path_value)
    if source.name.startswith('.env') or source.resolve(strict=False).name.startswith('.env'):
        raise ValueError('Input is not a bounded metadata receipt')
    flags = os.O_RDONLY | getattr(os, 'O_NONBLOCK', 0) | getattr(os, 'O_BINARY', 0)
    fd = os.open(source, flags)
    try:
        stream = os.fdopen(fd, 'rb')
    except BaseException:
        os.close(fd)
        raise
    with stream:
        if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
            raise ValueError('Input is not a bounded metadata receipt')
        raw = stream.read(32769)
    if len(raw) > 32768:
        raise ValueError('Input is not a bounded metadata receipt')
    return json.loads(raw.decode('utf-8'))
def export(data, root, output):
    if not isinstance(data, dict) or not isinstance(data.get('dependencies', []), list):
        raise ValueError('Expected a receipt object and a dependency list')
    for key in ('status', 'lifecycle', 'task_id', 'last_verified'):
        if data.get(key) is not None and not isinstance(data[key], str):
            raise ValueError('Invalid field type')
    if set(data)-FIELDS or data.get('sanitised') is not True: raise ValueError('Only explicitly sanitised allowlisted metadata is accepted')
    if data.get('status') not in STATUSES or data.get('lifecycle') not in {'start','checkpoint','blocked','complete'}: raise ValueError('Invalid lifecycle/status')
    task=data.get('task_id','')
    if not isinstance(task, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,119}',task): raise ValueError('Invalid stable task ID')
    for key in ['title','source_reference']:
        if not isinstance(data.get(key),str) or not data[key].strip(): raise ValueError('Required metadata missing')
    for key in ['title','source_reference','blocker','next_action','source_revision']:
        if key in data and (not isinstance(data[key],str) or len(data[key])>1000): raise ValueError('Invalid metadata text')
    if not isinstance(data.get('evidence',[]),list) or not all(isinstance(x,str) and x.strip() and len(x)<=1000 for x in data.get('evidence',[])): raise ValueError('Evidence must contain non-blank locations only')
    for dep in data.get('dependencies',[]):
        if not isinstance(dep,dict) or not isinstance(dep.get('task_id'),str) or not isinstance(dep.get('project'),str) or set(dep)!={'project','task_id'} or dep['project'] not in {'Ward Flow','PsychSift','Caring Contacts','Communication'} or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,119}',dep['task_id']): raise ValueError('Invalid dependency link')
    last=data.get('last_verified')
    last_stamp = None
    if last is not None:
        last_stamp = parse_timestamp(last)
        if last_stamp > datetime.datetime.now(datetime.timezone.utc): raise ValueError('Verification time must be a past timezone-aware timestamp')
    if data['status']=='Completed' and (data['lifecycle']!='complete' or not data.get('evidence') or not last): raise ValueError('Completion requires verified evidence')
    if data['lifecycle']=='complete' and data['status']!='Completed': raise ValueError('Completion lifecycle/status mismatch')
    if data['status']=='Blocked' and not data.get('blocker','').strip():
        raise ValueError('Blocked receipt requires blocker')
    if data['lifecycle']=='blocked' and (data['status'] not in {'Blocked','Needs you'} or not data.get('blocker','').strip()): raise ValueError('Blocked receipt requires blocker')
    def git(*args):
        r=subprocess.run(['git','-C',str(root),*args],capture_output=True,text=True,check=True);return r.stdout.strip()
    def identity(url): return re.fullmatch(rf'(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/){re.escape(REPOSITORY)}(?:\.git)?/?',url,re.IGNORECASE) is not None
    push_urls = git('remote','get-url','--push','--all','origin').splitlines()
    if not identity(git('remote','get-url','origin')) or not push_urls or not all(identity(url) for url in push_urls): raise ValueError('Wrong owning repository')
    head=git('rev-parse','HEAD')
    stale=not data.get('source_revision') or data['source_revision']!=head
    key=hashlib.sha256((REPOSITORY+'\n'+task).encode()).hexdigest()
    destination=pathlib.Path(output)/PROJECT.lower().replace(' ','-')/(key+'.json')
    record={'schema_version':1,'project':PROJECT,'repository':REPOSITORY,'source_identity':REPOSITORY+':'+task,'task':data,'observed_head':head,'stale_source':stale,'reconciliation':'pending; local export is not Notion delivery'}
    if destination.exists():
        previous=json.loads(destination.read_text(encoding='utf-8'))
        if not isinstance(previous,dict) or not isinstance(previous.get('task'),dict):
            raise ValueError('Invalid saved receipt')
        prior=previous['task'].get('last_verified')
        prior_stamp = None if prior is None else parse_timestamp(prior, 'Saved verification time')
        if prior is not None and last is None:
            last = prior
            last_stamp = prior_stamp
            record['task'] = dict(data, last_verified=prior)
        if prior_stamp is not None and last_stamp is not None and last_stamp < prior_stamp: raise ValueError('Verification time cannot regress')
        prior_evidence = previous['task'].get('evidence', [])
        if prior_evidence is None:
            prior_evidence = []
        if not isinstance(prior_evidence, list):
            raise ValueError('Invalid saved receipt')
        prior_revision = previous['task'].get('source_revision')
        if prior_revision is not None and not isinstance(prior_revision, str):
            raise ValueError('Invalid saved receipt')
        if prior_stamp != last_stamp and prior_evidence == data.get('evidence', []) and (prior_revision or None) == (data.get('source_revision') or None): raise ValueError('Unchanged evidence cannot refresh Last verified')
    destination.parent.mkdir(parents=True,exist_ok=True)
    temp = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=destination.parent, delete=False) as stream:
            temp = pathlib.Path(stream.name)
            json.dump(record, stream, indent=2, sort_keys=True, allow_nan=False)
            stream.write('\n')
            stream.flush()
            os.fsync(stream.fileno())
        temp.replace(destination)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)
    return destination
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--input',required=True);p.add_argument('--output-directory',required=True);p.add_argument('--repo',default=str(pathlib.Path(__file__).resolve().parent.parent));a=p.parse_args()
    try:
        result=export(read_input(a.input),pathlib.Path(a.repo),a.output_directory)
        print('Local sanitised receipt exported; Notion reconciliation remains pending.')
    except (ValueError,KeyError,TypeError,OSError,subprocess.SubprocessError):
        raise SystemExit('Receipt rejected; check metadata, repository identity and evidence. No input contents printed.')
