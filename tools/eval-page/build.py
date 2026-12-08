import json, re
sql = open('../../app/supabase/migrations/0026_eval_set.sql', encoding='utf-8').read()
cases = []
for m in re.finditer(r"\('(c\d\d)','(\w+)','(\w+)','([^']*)',(E?)'([^']*)'\)", sql):
    cid, genre, kind, title, e, mat = m.groups()
    if e: mat = mat.replace('\\n', '\n')
    cases.append(dict(id=cid, genre=genre, kind=kind, title=title, material=mat))
outs = json.load(open('outputs.json', encoding='utf-8'))
pairs = [dict(c, plain=outs[c['id']]['plain'], craft=outs[c['id']]['craft']) for c in cases]
d = dict(run='r1', labels=dict(plain='규칙 전', craft='글맛 규칙'), pairs=pairs)
t = open('template.html', encoding='utf-8').read()
blob = json.dumps(d, ensure_ascii=False).replace('<', '\\u003c')
open('index.html', 'w', encoding='utf-8').write(t.replace('/*PAIRS*/', blob))
print(len(pairs), 'pairs', len(blob))
