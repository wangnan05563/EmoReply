#!/usr/bin/env python3
# T06066 端侧 LLM A/B：24 条脱敏聊天样本，逐条请求 llama-server，记录延迟/显存/可用性启发式。
import json, os, re, subprocess, sys, time, urllib.request

ROOT = r"D:\code\otherProjects\EmoReply"
SAMPLES = os.path.join(ROOT, "docs", "evidence", "T06066", "samples.json")
OUTDIR = os.path.join(ROOT, "docs", "evidence", "T06066", "results")
ADB = r"E:\Android\sdk\platform-tools\adb.exe"
URL = "http://127.0.0.1:18080/v1/chat/completions"
SYSTEM = ("你是微信/钉钉聊天里的“我”。只写一条可以直接发给对方的中文消息，1-2 句，"
          "不超过 60 字。规则：1. 必须回应当前消息的具体信息，并沿用历史对话已约定的"
          "地点、时间、金额，不要自行改变；2. 对方道歉/改期时先表示没关系，再给新安排；"
          "3. 不要编造对方没说的信息，不确定就含糊确认；"
          "4. 不要用“你可以/建议你/你应该”这类给用户的建议口吻；"
          "5. 不要解释，不要复述对方原话，不要加“我：”；6. 用第一人称，语气自然。"
          "示例：\n"
          "历史：对方：我在地铁上，马上到。我：我在A口等你。\n"
          "当前：对方：路上堵，还要十分钟。\n"
          "回复：没事，不着急，我还在A口等你。\n"
          "历史：对方：今晚还加班吗？我：可能到八点。\n"
          "当前：对方：先给你点份牛肉面可以吗？\n"
          "回复：可以，我不吃辣，八点左右到。")


def adb(*args):
    return subprocess.run([ADB, "-s", "emulator-5554", *args], capture_output=True, text=True, timeout=30).stdout.strip()


def server_pid():
    return adb("shell", "pidof llama-server").strip().splitlines()[0].strip()


def mem_kb(pid):
    out = adb("shell", f"cat /proc/{pid}/status")
    vals = {}
    for line in out.splitlines():
        m = re.match(r"(VmRSS|VmHWM):\s+(\d+) kB", line)
        if m:
            vals[m.group(1)] = int(m.group(2))
    return vals


def cjk_ratio(s):
    body = re.sub(r"\s+", "", s)
    if not body:
        return 0.0
    return len(re.findall(r"[\u4e00-\u9fff]", body)) / len(body)


def repeated(s):
    # 连续 4 字片段重复率：越高越像复读/退化
    body = re.sub(r"\s+", "", s)
    if len(body) < 8:
        return 0.0
    grams = [body[i:i + 4] for i in range(len(body) - 3)]
    return 1.0 - len(set(grams)) / len(grams)


def score(content):
    c = (content or "").strip()
    flags = []
    if len(c) < 4 or len(c) > 260:
        flags.append("length")
    if cjk_ratio(c) < 0.45:
        flags.append("non_chinese")
    if repeated(c) > 0.55:
        flags.append("repetition")
    if re.search(r"作为(一个)?AI|无法提供|不能提供|抱歉，?我不能|我只是", c, re.I):
        flags.append("refusal_or_meta")
    return {
        "usable": len(flags) == 0,
        "flags": flags,
        "len": len(c),
        "cjk_ratio": round(cjk_ratio(c), 3),
        "repetition": round(repeated(c), 3),
    }


def build_prompt(s):
    ctx = "\n".join(s["context"])
    return (f"历史对话：\n{ctx}\n当前消息：\n{s['current']}\n"
            f"请生成一条可以直接发送的回复。")


def main(model_key):
    samples = json.load(open(SAMPLES, encoding="utf-8"))
    pid = server_pid()
    before = mem_kb(pid)
    rows = []
    for i, s in enumerate(samples):
        payload = {
            "messages": [
                {"role": "system", "content": SYSTEM},
                {"role": "user", "content": build_prompt(s)},
            ],
            "max_tokens": 48,
            "temperature": 0.3,
            "top_p": 0.8,
            "repeat_penalty": 1.15,
            "seed": 42,
            "stop": ["\n\n"],
        }
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(URL, data=data, headers={"Content-Type": "application/json"})
        t0 = time.perf_counter()
        err = None
        content = ""
        timings = {}
        try:
            with urllib.request.urlopen(req, timeout=180) as resp:
                obj = json.loads(resp.read().decode("utf-8"))
            content = (obj.get("choices") or [{}])[0].get("message", {}).get("content", "")
            timings = obj.get("timings", {}) or {}
        except Exception as e:
            err = str(e)
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        row = {
            "id": s["id"], "platform": s["platform"], "scene": s["scene"],
            "current": s["current"], "expected": s["expected"],
            "reply": content, "elapsed_ms": elapsed_ms,
            "prompt_n": timings.get("prompt_n"), "predicted_n": timings.get("predicted_n"),
            "prompt_ms": timings.get("prompt_ms"), "predicted_ms": timings.get("predicted_ms"),
            "prompt_per_second": timings.get("prompt_per_second"),
            "predicted_per_second": timings.get("predicted_per_second"),
            "error": err, **score(content),
        }
        rows.append(row)
        print(f"[{i+1}/{len(samples)}] {s['id']} {elapsed_ms}ms usable={row['usable']} "
              f"tok/s={row['predicted_per_second']} :: {content[:80]}", flush=True)
    after = mem_kb(pid)
    vals = [r["elapsed_ms"] for r in rows if not r["error"]]
    report = {
        "model_key": model_key,
        "model_pid": pid,
        "samples": len(rows),
        "ok": sum(1 for r in rows if not r["error"]),
        "usable": sum(1 for r in rows if r["usable"]),
        "usable_rate": round(sum(1 for r in rows if r["usable"]) / len(rows), 4),
        "avg_elapsed_ms": round(sum(vals) / len(vals), 1) if vals else None,
        "median_elapsed_ms": round(sorted(vals)[len(vals) // 2], 1) if vals else None,
        "avg_predicted_per_second": round(sum(r["predicted_per_second"] for r in rows
                                               if r["predicted_per_second"]) /
                                          max(1, sum(1 for r in rows if r["predicted_per_second"])), 2),
        "mem_before_kb": before, "mem_after_kb": after,
        "peak_vmhwm_kb": after.get("VmHWM"),
        "rows": rows,
    }
    os.makedirs(OUTDIR, exist_ok=True)
    out = os.path.join(OUTDIR, f"ab-{model_key}-opt.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print(f"WROTE {out}")
    print(json.dumps({k: report[k] for k in report if k != "rows"}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "model")
