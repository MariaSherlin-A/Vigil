"""Summarise docs/evidence/*.jsonl exactly as captured (no numbers are invented)."""
import json,sys,os
E=os.path.join(os.path.dirname(__file__),'..','docs','evidence')
for n in sys.argv[1:] or ['timing','recovery','lock']:
    print('==',n); last=None; seg='start'
    for l in open(os.path.join(E,n+'.jsonl'),encoding='utf-8'):
        try: m=json.loads(l)
        except ValueError: print('bad line',l[:80]); continue
        if m['type']=='host_cmd':
            if last and m['cmd'] in('load on','prio dose 24','load off','crash sensor'): d=last['dose']; print('  before [%s]: cycles=%d misses=%d max_late_us=%d hist=%s sensor_err=%d guard=%s'%(m['cmd'],d['cycles'],d['misses'],d['max_late_us'],d['hist'],d['sensor_errors'],last.get('guard')))
        elif m['type']=='tick' and 'dose' in m: last=m
        elif m['type'] in('probe','event'): print('  ',{k:v for k,v in m.items() if k!='t_ms'})
    if last: print('  end:',last)
