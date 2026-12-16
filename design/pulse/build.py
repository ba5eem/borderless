"""Build the Pulse mockup (design direction E) from companies.json.

Usage: python3 -I design/pulse/build.py   (from the repo root)
Writes design/pulse/Pulse.dc.html, a Design-canvas artboard with the seed data inlined.
"""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
cs = json.load(open(os.path.join(ROOT, 'companies.json')))['companies']
SIZE = ['1-10', '11-50', '51-250', '251-1000', '1001-5000', '5001-10000', '10000+', 'unknown']
REMOTE = [None, 'fully_remote', 'remote_first', 'remote_friendly', 'hybrid']
STATUS = ['source_verified_worldwide', 'requires_verification', 'likely_region_restricted']
CONF = ['medium', 'low', 'unverified']
KIND = ['company_hosted_page', 'unknown_not_yet_detected', 'ats', 'external_job_platform']
def idx(lst, v):
    if v not in lst: lst.append(v)
    return lst.index(v)
tech, flags, src, basis, rows = [], [], [], [], []
for c in cs:
    w = c['worldwide_hiring']; e = w['evidence'][0]
    q = (e.get('region_text') or '').strip()
    if q.lower().rstrip('.') == 'worldwide': q = ''
    if len(q) > 180: q = q[:177].rstrip() + '…'
    rows.append([c['id'], c['name'], SIZE.index(c['company_size']['band']), REMOTE.index(c['remote_model']['value']),
        STATUS.index(w['status']), CONF.index(w['confidence']), [idx(tech, t) for t in c['tech_stack']['values']],
        c['careers']['ats']['platform'], KIND.index(c['careers']['ats']['kind']), 1 if c['careers']['ats_warning'] else 0,
        w['source_last_updated'], [idx(flags, f) for f in c['data_quality_flags']], 1 if c['recognition']['label'] == 'Well-known' else 0,
        c['careers']['careers_url'], c['website'], e['url'], idx(src, e.get('source_name')), idx(basis, w['basis']), c['aliases'], q])
data = json.dumps({'size': SIZE, 'remote': REMOTE, 'status': STATUS, 'conf': CONF, 'kind': KIND, 'tech': tech, 'flags': flags, 'src': src, 'basis': basis, 'rows': rows}, ensure_ascii=False, separators=(',', ':'))
assert '</script' not in data.lower()
core = open(os.path.join(HERE, 'core.js')).read() + '\n' + open(os.path.join(HERE, 'viz.js')).read()
t = open(os.path.join(HERE, 'Pulse.template.html')).read()
t = t.replace('/*CORE*/', core + '\nraw() { return /*DATA*/; }\n').replace('/*DATA*/', data)
open(os.path.join(HERE, 'Pulse.dc.html'), 'w').write(t)
print('wrote design/pulse/Pulse.dc.html', len(t), 'bytes')
