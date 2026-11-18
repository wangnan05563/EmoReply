package com.emoreply.poc.capture

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.Log
import com.paddle.ocr.PaddleOCR
import com.paddle.ocr.PaddleOCRConfig
import com.paddle.ocr.model.OCRRunResult
import com.paddle.ocr.util.OpenCVUtils
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/**
 * PP-OCRv6-tiny 固定 OCR 引擎（T06065 落地）。
 *
 * 模型随 APK 内置（`ppocr-sdk` assets：det/rec/yml 合计约 6.30MB），
 * 运行时为 ONNX Runtime + OpenCV；识别器进程内复用，首次加载约 1.7s。
 *
 * 注意：这里用 [runBlocking] 把 suspend API 收敛为同步调用，因为
 * [EmoReplyReaderService.captureViaScreenshot] 本来就在后台线程执行，
 * 调用方不需要额外的协程作用域；超时防止异常模型卡死读屏流程。
 */
object PaddleOcrEngine {

    private const val TAG = "PaddleOCR"
    private const val DEFAULT_TIMEOUT_MS = 15_000L

    @Volatile
    private var engine: PaddleOCR? = null
    private val lock = Any()

    /**
     * 识别一张已裁剪的聊天区 Bitmap；失败/超时返回 null，由调用方记录并返回空结果。
     * 不在这里回收 bitmap——调用方仍要拿它做气泡颜色判侧。
     */
    fun recognize(
        context: Context,
        bitmap: Bitmap,
        timeoutMs: Long = DEFAULT_TIMEOUT_MS,
    ): OCRRunResult? {
        val instance = ensureLoaded(context) ?: return null
        return runCatching {
            runBlocking {
                withTimeout(timeoutMs) { instance.recognize(bitmap) }
            }
        }.onFailure {
            Log.e(TAG, "recognize failed: ${it.javaClass.simpleName}: ${it.message}", it)
        }.getOrNull()
    }

    /**
     * 无障碍服务连接后后台预热：ONNX 首次图优化/首帧推理约 10s+（x86_64 模拟器实测），
     * 放在用户第一次点「读屏」之前做掉，避免首读超时；失败不影响后续懒加载。
     */
    fun warmUp(context: Context) {
        val bmp = Bitmap.createBitmap(320, 160, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        canvas.drawColor(Color.WHITE)
        val paint = Paint().apply {
            color = Color.BLACK
            textSize = 40f
            isAntiAlias = true
        }
        canvas.drawText("你好 EmoReply", 16f, 96f, paint)
        runCatching { recognize(context, bmp, timeoutMs = 30_000L) }
        bmp.recycle()
    }

    /** 进程内单例；首次调用完成 OpenCV/ONNX 初始化与模型加载。 */
    private fun ensureLoaded(context: Context): PaddleOCR? {
        engine?.let { return it }
        synchronized(lock) {
            engine?.let { return it }
            if (!OpenCVUtils.init(context.applicationContext)) {
                Log.e(TAG, "OpenCV init failed")
                return null
            }
            return runCatching {
                runBlocking {
                    PaddleOCR.create(
                        context = context.applicationContext,
                        // 聊天截图常见 1080x2340/1500；检测长边限到 640，优先保证读屏链路
                        // 的响应；960 长边在模拟器上 det 约 4.6-5.4s，640 预计降到 2-3s。
                        config = PaddleOCRConfig(
                            recScoreThresh = 0.0f,
                            recBatchSize = 1,
                            detLimitSideLen = 640,
                            detLimitType = "max",
                            detMaxSideLimit = 960,
                        ),
                    )
                }
            }.onSuccess {
                engine = it
                Log.i(TAG, "loaded tiny cold=${it.coldLoadTimeMs}ms")
            }.onFailure {
                Log.e(TAG, "load failed: ${it.javaClass.simpleName}: ${it.message}", it)
            }.getOrNull()
        }
    }

    /** 无障碍服务销毁时释放 ONNX session，避免进程内残留大块 native 内存。 */
    fun close() {
        synchronized(lock) {
            val current = engine ?: return
            engine = null
            runCatching { runBlocking { current.release() } }
                .onFailure { Log.w(TAG, "release failed: ${it.message}") }
        }
    }
}
