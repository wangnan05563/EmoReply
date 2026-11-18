import json, time, urllib.request, sys
sys.path.insert(0, r"D:\code\otherProjects\EmoReply\docs\evidence\T06066")
import run_ab_opt as R

samples = json.load(open(R.SAMPLES, encoding="utf-8"))
idx = int(sys.argv[1]) if len(sys.argv) > 1 else 1
orig = "--orig" in sys.argv
system = ("你是微信/钉钉聊天中的“我”。请根据对话上下文，用自然、口语化的中文生成一条"
          "可以直接发送的回复。要求：1-3 句；不编造事实；不重复对方原话；"
          "需要时先回应情绪再给信息；只输出回复正文，不要解释。") if orig else R.SYSTEM
s = samples[idx]
payload = {
    "messages": [
        {"role": "system", "content": system},
        {"role": "user", "content": R.build_prompt(s)},
    ],
    "max_tokens": 64 if orig else 48,
    "temperature": 0.7 if orig else 0.3,
    "top_p": 0.9 if orig else 0.8,
    "repeat_penalty": 1.1 if orig else 1.15,
    "seed": 42, "stop": ["\n\n"],
}
t0 = time.perf_counter()
req = urllib.request.Request(R.URL, data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                             headers={"Content-Type": "application/json"})
with urllib.request.urlopen(req, timeout=180) as resp:
    obj = json.loads(resp.read().decode("utf-8"))
print("elapsed_ms", round((time.perf_counter() - t0) * 1000, 1))
print("reply", obj["choices"][0]["message"]["content"])
print("timings", json.dumps(obj.get("timings", {}), ensure_ascii=False))
