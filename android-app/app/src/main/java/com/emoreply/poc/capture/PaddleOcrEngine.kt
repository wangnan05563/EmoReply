package com.emoreply.poc.capture

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.Log
import com.paddle.ocr.EngineConfig
import com.paddle.ocr.PaddleOCR
import com.paddle.ocr.PaddleOCRConfig
import com.paddle.ocr.model.OCRRunResult
import com.paddle.ocr.util.OpenCVUtils
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantReadWriteLock

/**
 * PP-OCRv6-tiny 固定 OCR 引擎（T06065 落地）。
 *
 * 模型随 APK 内置（`ppocr-sdk` assets：det/rec/yml 合计约 6.30MB），
 * 默认运行时为 ONNX Runtime + OpenCV；T06087 增加 MNN 后端用于体积/前向实验。
 *
 * 注意：这里用 [runBlocking] 把 suspend API 收敛为同步调用，因为
 * [EmoReplyReaderService.captureViaScreenshot] 本来就在后台线程执行，
 * 调用方不需要额外的协程作用域；超时防止异常模型卡死读屏流程。
 */
object PaddleOcrEngine {

    private const val TAG = "PaddleOCR"
    private const val DEFAULT_TIMEOUT_MS = 15_000L
    private val SUPPORTED_BACKENDS = setOf("ort", "mnn")

    private val engines = ConcurrentHashMap<String, PaddleOCR>()
    private val lock = Any()
    // close() 与 recognize() 互斥：读屏线程持读锁跑完 OCR，close 用写锁等待后再释放，
    // 避免 native session 还在推理时被 release 掉（use-after-free）。
    private val lifecycle = ReentrantReadWriteLock()
    // close() 在写锁超时后不能把「释放」丢掉：标记 pending，等当前推理释放读锁后
    // 由 recognize 的 finally 再补一次 close，避免 native session 永久滞留到进程退出。
    @Volatile
    private var pendingClose = false

    /**
     * 识别一张已裁剪的聊天区 Bitmap；失败/超时返回 null，由调用方记录并返回空结果。
     * 不在这里回收 bitmap——调用方仍要拿它做气泡颜色判侧。
     *
     * @param backend "ort"（默认）或 "mnn"；MNN 仅用于 T06087 实验入口。
     */
    fun recognize(
        context: Context,
        bitmap: Bitmap,
        timeoutMs: Long = DEFAULT_TIMEOUT_MS,
        backend: String = "ort",
    ): OCRRunResult? {
        val readLock = lifecycle.readLock()
        readLock.lock()
        try {
            val instance = ensureLoaded(context, backend) ?: return null
            return runCatching {
                runBlocking {
                    withTimeout(timeoutMs) { instance.recognize(bitmap) }
                }
            }.onFailure {
                Log.e(TAG, "recognize failed backend=$backend: ${it.javaClass.simpleName}: ${it.message}", it)
            }.getOrNull()
        } finally {
            readLock.unlock()
            // close 在写锁超时时只设了 pendingClose；当前读锁释放后补做一次释放。
            if (pendingClose) close()
        }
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

    /** 进程内按后端复用；首次调用完成 OpenCV/推理引擎初始化与模型加载。 */
    private fun ensureLoaded(context: Context, backend: String): PaddleOCR? {
        val key = backend.lowercase()
        // 只允许已知后端，避免调用方传入任意字符串导致每个值都建一套 native session。
        if (key !in SUPPORTED_BACKENDS) {
            Log.w(TAG, "unsupported backend=$key")
            return null
        }
        engines[key]?.let { return it }
        synchronized(lock) {
            engines[key]?.let { return it }
            if (engines.size >= SUPPORTED_BACKENDS.size) {
                Log.w(TAG, "backend cache full, refuse new backend=$key")
                return null
            }
            if (!OpenCVUtils.init(context.applicationContext)) {
                Log.e(TAG, "OpenCV init failed backend=$key")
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
                        engineConfig = EngineConfig(backend = key),
                    )
                }
            }.onSuccess {
                engines[key] = it
                Log.i(TAG, "loaded backend=$key cold=${it.coldLoadTimeMs}ms")
            }.onFailure {
                Log.e(TAG, "load failed backend=$key: ${it.javaClass.simpleName}: ${it.message}", it)
            }.getOrNull()
        }
    }

    /** 无障碍服务销毁时释放各后端 session，避免进程内残留大块 native 内存。 */
    fun close() {
        // 读屏/预热可能正在跑；写锁最多等 2s，超时不能释放正在使用的 session。
        val writeLock = lifecycle.writeLock()
        if (!writeLock.tryLock(2, TimeUnit.SECONDS)) {
            pendingClose = true
            Log.w(TAG, "close deferred: OCR still in flight after 2s")
            return
        }
        try {
            synchronized(lock) {
                if (engines.isEmpty()) {
                    pendingClose = false
                    return
                }
                val current = engines.values.toList()
                engines.clear()
                current.forEach { instance ->
                    runCatching { runBlocking { instance.release() } }
                        .onFailure { Log.w(TAG, "release failed: ${it.message}") }
                }
                pendingClose = false
            }
        } finally {
            writeLock.unlock()
        }
    }
}
