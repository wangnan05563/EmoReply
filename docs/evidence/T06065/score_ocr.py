import json
import os
import statistics
import unicodedata

BASE = os.path.dirname(os.path.abspath(__file__))
RESULTS = os.path.join(BASE, "results")

GROUND_TRUTH = {
    "printed.png": """EmoReply OCR 轻量模型评测
今天下午三点开会，记得带上资料。
会议地点：A座12层会议室。
请把上次的纪要一并带来。
联系人：王经理 13800138000""",
    "chat.png": """对方：你到哪了？我在地铁上，马上到。
我：好，我在A口等你。
对方：今天中午吃什么？楼下新开了一家面馆。
我：可以，十二点楼下见。""",
    "handwriting_kai.png": """亲爱的妈妈：
我今天已经到家了，路上很顺利。
晚饭不用等我，我先去图书馆。
一切都好，勿念。""",
    "printed_small.png": """EmoReply OCR 轻量模型评测
今天下午三点开会，记得带上资料。
会议地点：A座12层会议室。
请把上次的纪要一并带来。
联系人：王经理 13800138000""",
    "chat_small.png": """对方：你到哪了？我在地铁上，马上到。
我：好，我在A口等你。
对方：今天中午吃什么？楼下新开了一家面馆。
我：可以，十二点楼下见。""",
}


def norm(text):
    text = unicodedata.normalize("NFKC", text)
    return "".join(ch for ch in text if not ch.isspace())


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


def main():
    rows = []
    for fname in sorted(os.listdir(RESULTS)):
        if not fname.endswith(".json"):
            continue
        with open(os.path.join(RESULTS, fname), encoding="utf-8") as f:
            data = json.load(f)
        if data.get("error"):
            print(fname, "ERROR", data["error"])
            continue
        model = data["variant"]
        cold = data.get("coldLoadMs")
        peak = data.get("peakPssKb")
        for img in data["images"]:
            name = img["image"]
            truth = norm(GROUND_TRUTH[name])
            samples = img["samples"]
            measured = [s for s in samples if s.get("round", 1) >= 2] or samples
            texts = [norm(s["text"].replace("|", "\n")) for s in measured]
            text = texts[-1]
            dist = levenshtein(truth, text)
            cer = dist / max(1, len(truth))
            exact = any(t == truth for t in texts)
            det = statistics.median(s["detMs"] for s in measured)
            rec = statistics.median(s["recMs"] for s in measured)
            total = statistics.median(s["totalMs"] for s in measured)
            best = min(s["totalMs"] for s in measured)
            rows.append({
                "model": model,
                "image": name,
                "chars": len(truth),
                "edit_distance": dist,
                "cer": round(cer, 4),
                "exact": exact,
                "det_ms": det,
                "rec_ms": rec,
                "total_ms": total,
                "best_ms": best,
                "lines": measured[-1]["lines"],
                "cold_load_ms": cold,
                "peak_pss_mb": round(peak / 1024, 1) if peak else None,
                "text": text,
            })

    print(f"{'model':18} {'image':22} {'CER':>7} {'exact':>6} {'det':>6} {'rec':>6} {'med':>7} {'best':>6} {'lines':>5} {'cold':>6} {'PSS':>7}")
    for r in rows:
        print(f"{r['model']:18} {r['image']:22} {r['cer']:7.2%} {str(r['exact']):>6} "
              f"{r['det_ms']:6} {r['rec_ms']:6} {r['total_ms']:7} {r['best_ms']:6} {r['lines']:5} "
              f"{r['cold_load_ms']:6} {r['peak_pss_mb']:7}")

    # Aggregate CER weighted by ground-truth characters.
    print("\nAggregate:")
    for model in sorted({r["model"] for r in rows}):
        mr = [r for r in rows if r["model"] == model]
        chars = sum(r["chars"] for r in mr)
        dist = sum(r["edit_distance"] for r in mr)
        print(f"{model:18} weighted CER {dist / chars:.2%}  exact {sum(r['exact'] for r in mr)}/{len(mr)}  "
              f"mean total {statistics.mean(r['total_ms'] for r in mr):.0f} ms  cold {mr[0]['cold_load_ms']} ms  peak {mr[0]['peak_pss_mb']} MB")

    with open(os.path.join(BASE, "ocr-benchmark-summary.json"), "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
