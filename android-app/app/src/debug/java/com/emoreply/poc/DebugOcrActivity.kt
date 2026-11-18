package com.emoreply.poc

import android.app.Activity
import android.graphics.BitmapFactory
import android.os.Bundle
import android.os.Debug
import android.util.Log
import android.widget.TextView
import com.emoreply.poc.capture.PaddleOcrEngine

/**
 * 仅 debug 包可用的 PP-OCRv6-tiny 自检入口（T06065 落地验证）。
 *
 * 启动方式：
 *   adb shell am start -n com.emoreply.poc/.DebugOcrActivity
 * 结果同时写入 logcat（tag=OcrSelfTest），不参与正式读屏流程。
 */
class DebugOcrActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val view = TextView(this).apply {
            text = "OCR self-test running…"
            textSize = 18f
        }
        setContentView(view)

        Thread {
            val t0 = System.currentTimeMillis()
            val text = runCatching {
                assets.open("ocr-selftest/chat.png").use { BitmapFactory.decodeStream(it) }
            }.getOrNull()?.let { bmp ->
                try {
                    val summaries = mutableListOf<String>()
                    // 第一轮包含 ONNX 首次图优化；后两轮是同进程稳态，分开记录。
                    repeat(3) { round ->
                        val run = PaddleOcrEngine.recognize(this, bmp, timeoutMs = 30_000L)
                        val lines = run?.lineCount ?: 0
                        val totalMs = run?.totalTimeMs ?: 0L
                        val detMs = run?.detectionTimeMs ?: 0L
                        val recMs = run?.recognitionTimeMs ?: 0L
                        val pssKb = Debug.getPss()
                        val body = run?.results?.joinToString(" | ") { it.text } ?: "null"
                        val detShape = run?.detInputShape?.joinToString("x") ?: "-"
                        val detPre = run?.detPreprocessMs ?: 0L
                        val detInf = run?.detInferenceMs ?: 0L
                        val detPost = run?.detPostprocessMs ?: 0L
                        val recPre = run?.recPreprocessMs ?: 0L
                        val recInf = run?.recInferenceMs ?: 0L
                        val recPost = run?.recPostprocessMs ?: 0L
                        val pipe = run?.pipelineOverheadMs ?: 0L
                        val line = "round=$round lines=$lines detShape=$detShape " +
                            "detPre=$detPre detInf=$detInf detPost=$detPost " +
                            "recPre=$recPre recInf=$recInf recPost=$recPost pipe=$pipe " +
                            "detMs=$detMs recMs=$recMs totalMs=$totalMs pssKb=$pssKb body=$body"
                        Log.i("OcrSelfTest", line)
                        summaries.add(line)
                    }
                    summaries.joinToString("\n")
                } finally {
                    bmp.recycle()
                }
            } ?: "sample decode failed"

            val elapsed = System.currentTimeMillis() - t0
            Log.i("OcrSelfTest", "elapsedMs=$elapsed")
            runOnUiThread { view.text = text }
        }.start()
    }
}
