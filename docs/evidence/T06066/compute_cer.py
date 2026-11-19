#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""计算 50 张聊天布局样本的 CER / 延迟 / PSS 汇总。

数据：
  release/ocr-bench/ocr-samples/manifest.json（逐行 ground truth）
  release/ocr-bench/ocr-samples/results.json（模拟器批量识别结果）

CER 口径：NFKC 归一化、去空白后，字符级 Levenshtein 距离 / ground truth 字符数。
同时给出 filtered CER：剔除 1–2 个纯 ASCII 字符的检测噪声行（深色图实测会出现孤立数字）。
"""
import argparse
import json
import re
import statistics
import unicodedata
from pathlib import Path


def norm(s):
    s = unicodedata.normalize("NFKC", s or "")
    return re.sub(r"\s+", "", s)


def levenshtein(a, b):
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def percentile(values, p):
    if not values:
        return None
    vals = sorted(values)
    idx = int((len(vals) - 1) * p)
    return vals[idx]


def stats(values):
    if not values:
        return {"count": 0}
    return {
        "count": len(values),
        "mean": round(statistics.mean(values), 3),
        "median": round(statistics.median(values), 3),
        "p90": percentile(values, 0.9),
        "min": min(values),
        "max": max(values),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--samples", default=r"D:\code\otherProjects\EmoReply\release\ocr-bench\ocr-samples")
    args = ap.parse_args()
    root = Path(args.samples)
    manifest = {x["id"]: x for x in json.loads((root / "manifest.json").read_text(encoding="utf-8"))}
    results = json.loads((root / "results.json").read_text(encoding="utf-8"))

    rows = []
    for r in results:
        m = manifest[r["id"]]
        expected = norm("".join(m["expected"]))
        recognized = norm(r.get("recognized", ""))
        filtered_lines = [
            line for line in (r.get("recognized", "") or "").splitlines()
            if not re.fullmatch(r"[0-9A-Za-z]{1,2}", line.strip())
        ]
        filtered = norm("".join(filtered_lines))
        dist = levenshtein(expected, recognized)
        fdist = levenshtein(expected, filtered)
        rows.append({
            "id": r["id"],
            "scenario": m["scenario"],
            "style": m["style"],
            "fontPx": m["fontPx"],
            "expectedChars": len(expected),
            "recognizedChars": len(recognized),
            "cer": round(dist / max(1, len(expected)), 4),
            "filteredCer": round(fdist / max(1, len(expected)), 4),
            "lines": r.get("lines", 0),
            "totalMs": r.get("totalMs", 0),
            "wallMs": r.get("wallMs", 0),
            "pssKb": r.get("pssKb", 0),
            "error": r.get("error"),
        })

    groups = {}
    for key in ("style", "scenario"):
        for row in rows:
            groups.setdefault(key, {}).setdefault(str(row[key]), []).append(row)
    group_stats = {}
    for key, entries in groups.items():
        group_stats[key] = {}
        for name, items in entries.items():
            group_stats[key][name] = {
                "samples": len(items),
                "cerMean": round(statistics.mean(x["cer"] for x in items), 4),
                "filteredCerMean": round(statistics.mean(x["filteredCer"] for x in items), 4),
                "latencyMs": stats([x["totalMs"] for x in items]),
                "pssMaxKb": max(x["pssKb"] for x in items),
            }

    summary = {
        "schemaVersion": 1,
        "sampleCount": len(rows),
        "device": "emulator-5554 / Android 14 / x86_64 / 4 vCPU / 6GB",
        "note": "合成聊天布局代理样本，非用户真实微信/钉钉聊天记录；结果只用于识别下限和体积/性能判断。",
        "overall": {
            "cerMean": round(statistics.mean(x["cer"] for x in rows), 4),
            "cerMedian": round(statistics.median(x["cer"] for x in rows), 4),
            "cerP90": round(percentile([x["cer"] for x in rows], 0.9), 4),
            "cerMax": max(x["cer"] for x in rows),
            "filteredCerMean": round(statistics.mean(x["filteredCer"] for x in rows), 4),
            "filteredCerMedian": round(statistics.median(x["filteredCer"] for x in rows), 4),
            "exactCount": sum(1 for x in rows if x["cer"] == 0),
            "cerUnder05": sum(1 for x in rows if x["cer"] <= 0.05),
            "cerUnder10": sum(1 for x in rows if x["cer"] <= 0.10),
            "latencyMs": stats([x["totalMs"] for x in rows]),
            "pssMaxKb": max(x["pssKb"] for x in rows),
            "pssMeanKb": round(statistics.mean(x["pssKb"] for x in rows), 1),
        },
        "byStyle": group_stats.get("style", {}),
        "byScenario": group_stats.get("scenario", {}),
        "rows": rows,
    }
    (root / "cer-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    print("samples:", len(rows))
    print("overall CER mean=%.4f median=%.4f p90=%.4f max=%.4f" % (
        summary["overall"]["cerMean"], summary["overall"]["cerMedian"],
        summary["overall"]["cerP90"], summary["overall"]["cerMax"]))
    print("filtered CER mean=%.4f median=%.4f" % (
        summary["overall"]["filteredCerMean"], summary["overall"]["filteredCerMedian"]))
    print("exact=%d <=0.05=%d <=0.10=%d" % (
        summary["overall"]["exactCount"], summary["overall"]["cerUnder05"], summary["overall"]["cerUnder10"]))
    print("latency:", summary["overall"]["latencyMs"])
    print("pss mean=%.1fKB max=%.1fKB" % (
        summary["overall"]["pssMeanKb"], summary["overall"]["pssMaxKb"]))
    print("\nby style:")
    for name, s in summary["byStyle"].items():
        print("%-18s n=%2d CER=%.4f filtered=%.4f meanMs=%.0f maxPss=%.0fKB" % (
            name, s["samples"], s["cerMean"], s["filteredCerMean"],
            s["latencyMs"]["mean"], s["pssMaxKb"]))


if __name__ == "__main__":
    main()
