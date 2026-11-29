package com.paddle.ocr.engine

import android.content.Context
import com.paddle.ocr.EngineConfig
import com.paddle.ocr.model.OCRError

/**
 * MNN 3.6.2 推理后端。模型为 mnnconvert 从同一套 PP-OCRv6-tiny ONNX 转换出的 FP16 版本。
 * 这里只替换 det/rec 的 session；图片预处理和 DB/CTC 后处理复用 ppocr-sdk 现有实现。
 */
class MnnSessionManager(
    private val context: Context,
    private val config: EngineConfig,
) : OcrSessionManager {
    private var detHandle = 0L
    private var recHandle = 0L

    override var coldLoadTimeMs: Long = 0
        private set

    @Synchronized
    override fun loadModels(detAssetPath: String, recAssetPath: String) {
        val loadStart = System.currentTimeMillis()
        try {
            val detBytes = readModelAsset(detAssetPath)
            val recBytes = readModelAsset(recAssetPath)
            detHandle = MnnNative.create(detBytes, config.numThreads)
            if (detHandle == 0L) {
                throw OCRError.ModelLoadFailed("detection", Exception("MNN create returned 0"))
            }
            recHandle = MnnNative.create(recBytes, config.numThreads)
            if (recHandle == 0L) {
                throw OCRError.ModelLoadFailed("recognition", Exception("MNN create returned 0"))
            }
            coldLoadTimeMs = System.currentTimeMillis() - loadStart
        } catch (t: Throwable) {
            release()
            throw t
        }
    }

    @Synchronized
    override fun runDetection(input: FloatArray, shape: LongArray): Pair<FloatArray, LongArray> {
        if (detHandle == 0L) {
            throw OCRError.ModelLoadFailed("detection", Exception("MNN session not initialized"))
        }
        return run(detHandle, input, shape, "detection")
    }

    @Synchronized
    override fun runRecognition(input: FloatArray, shape: LongArray): Pair<FloatArray, LongArray> {
        if (recHandle == 0L) {
            throw OCRError.ModelLoadFailed("recognition", Exception("MNN session not initialized"))
        }
        return run(recHandle, input, shape, "recognition")
    }

    @Synchronized
    override fun release() {
        val det = detHandle
        val rec = recHandle
        detHandle = 0L
        recHandle = 0L
        if (det != 0L) runCatching { MnnNative.release(det) }
        if (rec != 0L) runCatching { MnnNative.release(rec) }
    }

    private fun run(
        handle: Long,
        input: FloatArray,
        shape: LongArray,
        modelName: String,
    ): Pair<FloatArray, LongArray> {
        val intShape = IntArray(shape.size) { shape[it].toInt() }
        val output = try {
            MnnNative.run(handle, input, intShape)
        } catch (t: Throwable) {
            throw OCRError.InferenceFailed(modelName, t)
        } ?: throw OCRError.InferenceFailed(modelName, Exception("MNN returned null output"))
        return output.data to output.shape
    }

    private fun readModelAsset(assetPath: String): ByteArray {
        return try {
            context.assets.open(assetPath).use { it.readBytes() }
        } catch (t: Throwable) {
            throw OCRError.ModelNotFound(assetPath, t)
        }
    }
}
