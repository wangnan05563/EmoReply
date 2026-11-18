import json, glob
base = r'D:\code\otherProjects\EmoReply\docs\evidence\T06066\results'
for f in sorted(glob.glob(base + r'\ab-*.json')):
    r = json.load(open(f, encoding='utf-8'))
    print('\n###', r['model_key'])
    for x in r['rows']:
        print(x['id'], '|', x['reply'].strip(), '| exp=', x['expected'])
