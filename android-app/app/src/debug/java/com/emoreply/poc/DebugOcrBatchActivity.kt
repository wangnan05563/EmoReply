package com.emoreply.poc

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Bundle
import android.os.Debug
import android.util.Log
import android.view.WindowManager
import android.widget.TextView
import com.emoreply.poc.capture.PaddleOcrEngine
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * 仅 debug 包可用的 OCR 批量评测入口。
 *
 * 读取应用外部目录 `ocr-samples/manifest.json`，逐张识别聊天区（裁掉顶部标题栏和底部输入栏），
 * 将每张图的耗时、PSS、识别文本写入 `ocr-samples/results.json`。不参与正式读屏流程。
 *
 * 启动：
 *   adb shell am start -n com.emoreply.poc/.DebugOcrBatchActivity
 */
class DebugOcrBatchActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val view = TextView(this).apply {
            text = "OCR batch running…"
            textSize = 18f
        }
        setContentView(view)

        val backend = intent.getStringExtra("backend")?.lowercase() ?: "ort"
        Thread {
            // Android 11+ 对 /sdcard/Android/data 的 adb 直写有限制；优先读应用内部 files/ocr-samples。
            val internalRoot = File(filesDir, "ocr-samples")
            val externalRoot = getExternalFilesDir(null)?.resolve("ocr-samples")
            val root = if (internalRoot.isDirectory) internalRoot else externalRoot
            val manifestFile = root?.resolve("manifest.json")
            if (root == null || manifestFile == null || !manifestFile.isFile) {
                finishWith(view, "manifest missing: ${manifestFile?.absolutePath}")
                return@Thread
            }

            val items = runCatching {
                JSONArray(manifestFile.readText(Charsets.UTF_8))
            }.getOrElse {
                finishWith(view, "manifest parse failed: ${it.message}")
                return@Thread
            }
            val results = JSONArray()
            val started = System.currentTimeMillis()
            for (i in 0 until items.length()) {
                val item = items.getJSONObject(i)
                val id = item.optString("id", "sample-$i")
                val imageName = item.optString("image", "")
                val imageFile = File(root, imageName)
                val source = runCatching { BitmapFactory.decodeFile(imageFile.absolutePath) }
                    .getOrNull()
                if (source == null) {
                    results.put(JSONObject().apply {
                        put("id", id)
                        put("image", imageName)
                        put("style", item.optString("style"))
                        put("scenario", item.optString("scenario"))
                        put("error", "decode failed")
                        put("recognized", "")
                    })
                    Log.w("OcrBatch", "i=$i id=$id decode failed: ${imageFile.absolutePath}")
                    continue
                }

                // 只识别聊天区：顶部标题栏/状态栏和底部输入栏不进入评测，避免把固定 UI 文本算进 CER。
                val sourceWidth = source.width
                val sourceHeight = source.height
                val top = 260
                val bottom = 190
                val cropHeight = (sourceHeight - top - bottom).coerceAtLeast(1)
                val crop = Bitmap.createBitmap(source, 0, top, sourceWidth, cropHeight)
                source.recycle()

                val t0 = System.currentTimeMillis()
                val run = PaddleOcrEngine.recognize(this, crop, timeoutMs = 30_000L, backend = backend)
                val wallMs = System.currentTimeMillis() - t0
                crop.recycle()

                val payload = JSONObject().apply {
                    put("id", id)
                    put("image", imageName)
                    put("style", item.optString("style"))
                    put("scenario", item.optString("scenario"))
                    put("backend", backend)
                    put("width", sourceWidth)
                    put("height", sourceHeight)
                    put("lines", run?.lineCount ?: 0)
                    put("totalMs", run?.totalTimeMs ?: wallMs)
                    put("wallMs", wallMs)
                    put("detectionTimeMs", run?.detectionTimeMs ?: 0L)
                    put("recognitionTimeMs", run?.recognitionTimeMs ?: 0L)
                    put("detInferenceMs", run?.detInferenceMs ?: 0L)
                    put("recInferenceMs", run?.recInferenceMs ?: 0L)
                    put("detShape", run?.detInputShape?.joinToString("x") ?: "-")
                    put("pssKb", Debug.getPss())
                    put("recognized", run?.results?.joinToString("\n") { it.text } ?: "")
                    if (run == null) put("error", "recognize returned null")
                }
                results.put(payload)
                Log.i(
                    "OcrBatch",
                    "i=$i/${items.length()} id=$id lines=${run?.lineCount ?: 0} " +
                        "totalMs=${run?.totalTimeMs ?: wallMs} wallMs=$wallMs " +
                        "pssKb=${Debug.getPss()}",
                )
                runOnUiThread { view.text = "OCR batch $i/${items.length()}" }
            }

            val resultsFile = File(root, "results.json")
            resultsFile.writeText(results.toString(2), Charsets.UTF_8)
            val elapsed = System.currentTimeMillis() - started
            Log.i("OcrBatch", "done count=${items.length()} elapsedMs=$elapsed path=${resultsFile.absolutePath}")
            finishWith(view, "done count=${items.length()} elapsedMs=$elapsed\n${resultsFile.absolutePath}")
        }.start()
    }

    private fun finishWith(view: TextView, message: String) {
        Log.i("OcrBatch", message.replace('\n', ' '))
        runOnUiThread { view.text = message }
    }
}
