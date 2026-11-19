#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""拆解 APK 体积，输出 T06066 的整包体积表数据。

只读 APK（不修改）。当前工程产物分别位于：
  release/ocr-bench/app-debug-arm64-v8a.apk
  release/ocr-bench/app-debug-x86_64-batch.apk
"""
import argparse
import json
import re
import zipfile
from pathlib import Path

CATEGORIES = [
    ("models", re.compile(r"assets/models/")),
    ("opencv", re.compile(r"lib/[^/]+/libopencv_java4\.so")),
    ("onnxruntime", re.compile(r"lib/[^/]+/libonnxruntime\.so")),
    ("onnxruntime_jni", re.compile(r"lib/[^/]+/libonnxruntime4j_jni\.so")),
    ("libcxx", re.compile(r"lib/[^/]+/libc\+\+_shared\.so")),
    ("other_native", re.compile(r"lib/[^/]+/")),
    ("dex", re.compile(r"classes[0-9]*\.dex")),
    ("res", re.compile(r"res/")),
    ("assets_other", re.compile(r"assets/.*")),
]


def classify(name):
    for label, pattern in CATEGORIES:
        if pattern.search(name):
            return label
    if name.startswith("META-INF/"):
        return "meta"
    return "other"


def inspect(path):
    with zipfile.ZipFile(path) as z:
        entries = z.infolist()
        rows = []
        for e in entries:
            if e.is_dir():
                continue
            rows.append({
                "name": e.filename,
                "size": e.file_size,
                "compressed": e.compress_size,
                "category": classify(e.filename),
                "abi": (e.filename.split("/")[1] if e.filename.startswith("lib/") else ""),
            })
    total_compressed_file = path.stat().st_size
    total_uncompressed = sum(x["size"] for x in rows)
    by_category = {}
    for x in rows:
        c = by_category.setdefault(x["category"], {"uncompressed": 0, "compressed": 0, "count": 0})
        c["uncompressed"] += x["size"]
        c["compressed"] += x["compressed"]
        c["count"] += 1
    by_abi = {}
    for x in rows:
        if x["abi"]:
            c = by_abi.setdefault(x["abi"], {"uncompressed": 0, "compressed": 0, "count": 0})
            c["uncompressed"] += x["size"]
            c["compressed"] += x["compressed"]
            c["count"] += 1
    return {
        "file": str(path),
        "fileSize": total_compressed_file,
        "uncompressedTotal": total_uncompressed,
        "byCategory": by_category,
        "byAbi": by_abi,
        "topFiles": sorted(rows, key=lambda x: x["size"], reverse=True)[:20],
    }


def mb(v):
    return round(v / (1024 * 1024), 2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--arm64", default=r"D:\code\otherProjects\EmoReply\release\ocr-bench\app-debug-arm64-v8a.apk")
    ap.add_argument("--x86", default=r"D:\code\otherProjects\EmoReply\release\ocr-bench\app-debug-x86_64-batch.apk")
    ap.add_argument("--out", default=r"D:\code\otherProjects\EmoReply\release\ocr-bench\apk-size.json")
    args = ap.parse_args()
    arm64 = inspect(Path(args.arm64))
    x86 = inspect(Path(args.x86))

    key = ("models", "opencv", "onnxruntime", "onnxruntime_jni", "libcxx")
    for item in (arm64, x86):
        item["mbFileSize"] = mb(item["fileSize"])
        item["mbUncompressed"] = mb(item["uncompressedTotal"])
        item["ocrDirectMb"] = mb(sum(item["byCategory"].get(k, {}).get("uncompressed", 0) for k in key))
        item["ocrDirectWithoutLibcxxMb"] = mb(sum(
            item["byCategory"].get(k, {}).get("uncompressed", 0)
            for k in ("models", "opencv", "onnxruntime", "onnxruntime_jni")
        ))
        for c in item["byCategory"].values():
            c["mb"] = mb(c["uncompressed"])
        for a in item["byAbi"].values():
            a["mb"] = mb(a["uncompressed"])

    payload = {
        "schemaVersion": 1,
        "note": "fileSize 为 APK 压缩文件大小；byCategory 的 mb 为 zip 内未压缩大小。"
                 "ocrDirectMb 含 models+opencv+ort+jni+libcxx；libcxx 可能被其他 native 依赖共享。",
        "mlKitOcrAssetMb": 13.56,
        "arm64": arm64,
        "x86_64": x86,
        "comparison": {
            "arm64FileMb": arm64["mbFileSize"],
            "x86FileMb": x86["mbFileSize"],
            "arm64OcrDirectMb": arm64["ocrDirectMb"],
            "arm64OcrDirectBytes": sum(arm64["byCategory"].get(k, {}).get("uncompressed", 0) for k in key),
            "arm64OcrDirectWithoutLibcxxMb": arm64["ocrDirectWithoutLibcxxMb"],
            "arm64OcrDirectVsMlKit": round(
                sum(arm64["byCategory"].get(k, {}).get("uncompressed", 0) for k in key)
                / (13.56 * 1000 * 1000), 2
            ),
            "arm64ModelsMb": arm64["byCategory"].get("models", {}).get("mb"),
            "arm64OpenCvMb": arm64["byCategory"].get("opencv", {}).get("mb"),
            "arm64OrtMb": arm64["byCategory"].get("onnxruntime", {}).get("mb"),
        },
    }
    Path(args.out).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print("arm64 file %.2f MiB, uncompressed %.2f MiB, OCR direct %.2f MiB, vs MLKit %.2fx" % (
        arm64["mbFileSize"], arm64["mbUncompressed"], arm64["ocrDirectMb"],
        sum(arm64["byCategory"].get(k, {}).get("uncompressed", 0) for k in key) / (13.56 * 1000 * 1000)))
    for k, v in arm64["byCategory"].items():
        if v["mb"] >= 1:
            print("  %-16s %8.2f MB  (%d files)" % (k, v["mb"], v["count"]))
    print("x86 file %.2f MB, OCR direct %.2f MB" % (x86["mbFileSize"], x86["ocrDirectMb"]))
    for k, v in x86["byCategory"].items():
        if v["mb"] >= 1:
            print("  %-16s %8.2f MB" % (k, v["mb"]))


if __name__ == "__main__":
    main()
