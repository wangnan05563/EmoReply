import json, os, glob, statistics
base = r'D:\code\otherProjects\EmoReply\docs\evidence\T06066'
res = os.path.join(base, 'results')
manual = json.load(open(os.path.join(base, 'manual_scores.json'), encoding='utf-8'))
summary = {}
for model, scores in manual.items():
    if model == 'rubric':
        continue
    f = os.path.join(res, 'ab-' + model + '.json')
    r = json.load(open(f, encoding='utf-8'))
    rows = r['rows']
    for x in rows:
        s = scores.get(x['id'], [0, '未评分'])
        x['manual_score'] = s[0]
        x['manual_reason'] = s[1]
    vals = [x['elapsed_ms'] for x in rows if not x['error']]
    tok = [x['predicted_per_second'] for x in rows if x['predicted_per_second']]
    s2 = sum(1 for x in rows if x['manual_score'] == 2)
    s1 = sum(1 for x in rows if x['manual_score'] == 1)
    s0 = sum(1 for x in rows if x['manual_score'] == 0)
    summary[model] = {
        'strict_usable': s2,
        'strict_usable_rate': round(s2 / len(rows), 4),
        'lenient_usable': s2 + s1,
        'lenient_usable_rate': round((s2 + s1) / len(rows), 4),
        'unusable': s0,
        'avg_elapsed_ms': round(statistics.mean(vals), 1),
        'median_elapsed_ms': round(statistics.median(vals), 1),
        'p90_elapsed_ms': round(sorted(vals)[int(0.9 * (len(vals) - 1))], 1),
        'avg_predicted_per_second': round(statistics.mean(tok), 2),
        'peak_vmhwm_mb': round(r['peak_vmhwm_kb'] / 1024, 1),
        'peak_vmhwm_kb': r['peak_vmhwm_kb'],
        'model_file_mb': round(os.path.getsize(os.path.join(
            r'D:\code\otherProjects\EmoReply\release\llm-benchmark\models',
            {'qwen2.5-1.5b-q4_k_m': 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
             'qwen2.5-0.5b-q4_k_m': 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
             'gemma-3-270m-q8_0': 'gemma-3-270m-it-Q8_0.gguf'}[model])) / 1024 / 1024, 1),
    }
    r['manual_summary'] = summary[model]
    json.dump(r, open(f, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(summary, open(os.path.join(base, 'ab-summary.json'), 'w', encoding='utf-8'),
          ensure_ascii=False, indent=1)
print(json.dumps(summary, ensure_ascii=False, indent=1))
