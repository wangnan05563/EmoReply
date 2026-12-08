// Copyright (c) 2026 PaddlePaddle Authors. All Rights Reserved.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

package com.paddle.ocr.engine

import android.content.Context
import android.graphics.Bitmap
import com.paddle.ocr.EngineConfig
import com.paddle.ocr.PaddleOCRConfig
import com.paddle.ocr.model.ModelConfig
import com.paddle.ocr.model.OCRError
import com.paddle.ocr.model.OCRResult
import com.paddle.ocr.postprocess.BoxSorter
import com.paddle.ocr.postprocess.QuadTextCrop
import com.paddle.ocr.util.BitmapUtils

/**
 * MNN 是 T06087 的实验后端，源码在 debug 源集、模型由本地下载/转换；主源码不能直接引用它，
 * 否则 release 变体缺少 debug 的 MnnSessionManager 时会编译失败。
 * 这里按类名反射加载：MNN 类存在时走 MNN，不存在时明确报错，默认 ort 路径不受影响。
 */
private fun createSessionManager(
    context: Context,
    engineConfig: EngineConfig,
    useMnn: Boolean,
): OcrSessionManager {
    if (!useMnn) return ORTSessionManager(context, engineConfig)
    return try {
        val clazz = Class.forName("com.paddle.ocr.engine.MnnSessionManager")
        val ctor = clazz.getDeclaredConstructor(Context::class.java, EngineConfig::class.java)
        ctor.isAccessible = true
        ctor.newInstance(context, engineConfig) as OcrSessionManager
    } catch (t: Throwable) {
        throw OCRError.ModelLoadFailed("MNN backend", t)
    }
}

class OCREngine(
    context: Context,
    private val config: PaddleOCRConfig,
    engineConfig: EngineConfig,
    detModelAsset: String = "models/det/inference.onnx",
    recModelAsset: String = "models/rec/inference.onnx",
    recConfigAsset: String = "models/rec/inference.yml",
) {
    private val useMnn = engineConfig.backend.lowercase() == "mnn"
    private val sessionManager: OcrSessionManager = createSessionManager(context, engineConfig, useMnn)
    private val effectiveDetModelAsset = if (useMnn && detModelAsset == "models/det/inference.onnx") {
        "models/mnn/det-fp16.mnn"
    } else {
        detModelAsset
    }
    private val effectiveRecModelAsset = if (useMnn && recModelAsset == "models/rec/inference.onnx") {
        "models/mnn/rec-fp16.mnn"
    } else {
        recModelAsset
    }
    private val detectionEngine: DetectionEngine
    private val recognitionEngine: RecognitionEngine
    val coldLoadTimeMs: Long get() = sessionManager.coldLoadTimeMs

    init {
        // MNN 只接受 .mnn 模型；六参数 create() 允许调用方传自定义 .onnx 路径，
        // 若 backend=mnn 且路径仍为 .onnx，MNN 会按 ONNX 字节加载并报 native load failed。
        if (useMnn && (effectiveDetModelAsset.endsWith(".onnx") || effectiveRecModelAsset.endsWith(".onnx"))) {
            sessionManager.release()
            throw OCRError.ModelLoadFailed(
                "MNN backend with .onnx model path",
                IllegalArgumentException(
                    "backend=mnn requires .mnn models, got det=$effectiveDetModelAsset rec=$effectiveRecModelAsset",
                ),
            )
        }
        val configured = try {
            sessionManager.loadModels(effectiveDetModelAsset, effectiveRecModelAsset)
            val recModelConfig = ModelConfig.parse(context, recConfigAsset)
            recModelConfig
        } catch (t: Throwable) {
            sessionManager.release()
            throw t
        }
        detectionEngine = DetectionEngine(sessionManager, config)
        recognitionEngine = RecognitionEngine(sessionManager, configured.characterList)
    }

    fun run(bitmap: Bitmap): OCREngineResult {
        val srcMat = BitmapUtils.bitmapToBGRMat(bitmap)
        return runWithOwnedMat(srcMat)
    }

    fun run(imageBytes: ByteArray): OCREngineResult {
        val srcMat = BitmapUtils.imdecodeBGR(imageBytes)
        if (srcMat.empty()) {
            srcMat.release()
            throw OCRError.InvalidImage()
        }
        return runWithOwnedMat(srcMat)
    }

    private fun runWithOwnedMat(srcMat: org.opencv.core.Mat): OCREngineResult {
        return try {
            run(srcMat)
        } finally {
            srcMat.release()
        }
    }

    private fun run(srcMat: org.opencv.core.Mat): OCREngineResult {
        val totalStart = System.currentTimeMillis()
        val detResult = detectionEngine.detect(srcMat)
        val boxes = detResult.boxes

        if (boxes.isEmpty()) {
            val elapsed = System.currentTimeMillis() - totalStart
            return OCREngineResult(
                results = emptyList(),
                detectionTimeMs = detResult.timeMs,
                recognitionTimeMs = 0,
                totalTimeMs = elapsed,
                lineCount = 0,
                detPreprocessMs = detResult.preprocessMs,
                detInferenceMs = detResult.inferenceMs,
                detPostprocessMs = detResult.postprocessMs,
                detInputShape = detResult.inputShape,
                coldLoadTimeMs = sessionManager.coldLoadTimeMs,
            )
        }

        // 2. Sort boxes
        val sortedBoxes = BoxSorter.sortInReadingOrder(boxes)

        // 3. Crop and recognize text regions
        val batchSize = config.recBatchSize.coerceAtLeast(1)
        val recognition = recognizeBatches(srcMat, sortedBoxes, batchSize)

        val totalElapsed = System.currentTimeMillis() - totalStart
        val pipelineOverhead = totalElapsed - detResult.timeMs - recognition.timeMs

        return OCREngineResult(
            results = recognition.results,
            detectionTimeMs = detResult.timeMs,
            recognitionTimeMs = recognition.timeMs,
            totalTimeMs = totalElapsed,
            lineCount = recognition.results.size,
            detPreprocessMs = detResult.preprocessMs,
            detInferenceMs = detResult.inferenceMs,
            detPostprocessMs = detResult.postprocessMs,
            recPreprocessMs = recognition.preprocessMs,
            recInferenceMs = recognition.inferenceMs,
            recPostprocessMs = recognition.postprocessMs,
            pipelineOverheadMs = pipelineOverhead,
            coldLoadTimeMs = sessionManager.coldLoadTimeMs,
            detInputShape = detResult.inputShape,
            recInputShapes = recognition.inputShapes,
            perLineRecMs = recognition.perLineMs,
        )
    }

    private data class BatchRecognition(
        val results: List<OCRResult>,
        val inputShapes: List<List<Int>>,
        val perLineMs: List<Long>,
        val preprocessMs: Long,
        val inferenceMs: Long,
        val postprocessMs: Long,
        val timeMs: Long,
    )

    private data class CropBatch(
        val crops: MutableList<org.opencv.core.Mat>,
        val boxIndices: MutableList<Int>,
        val next: Int,
    )

    private fun recognizeBatches(
        srcMat: org.opencv.core.Mat,
        sortedBoxes: List<com.paddle.ocr.model.OCRBox>,
        batchSize: Int,
    ): BatchRecognition {
        var totalRecPreMs = 0L
        var totalRecInfMs = 0L
        var totalRecPostMs = 0L
        var totalRecMs = 0L
        val allResults = mutableListOf<OCRResult>()
        val recInputShapes = mutableListOf<List<Int>>()
        val perLineRecMs = mutableListOf<Long>()

        var i = 0
        while (i < sortedBoxes.size) {
            val batch = buildBatch(srcMat, sortedBoxes, i, batchSize)
            try {
                if (batch.crops.isNotEmpty()) {
                    val batchResult = recognitionEngine.recognize(batch.crops)
                    totalRecPreMs += batchResult.preprocessMs
                    totalRecInfMs += batchResult.inferenceMs
                    totalRecPostMs += batchResult.postprocessMs
                    totalRecMs += batchResult.timeMs
                    recInputShapes.add(batchResult.inputShape)
                    if (batchSize == 1) {
                        perLineRecMs.add(batchResult.timeMs)
                    }
                    appendRecognizedTexts(batchResult, batch.boxIndices, sortedBoxes, allResults)
                }
            } finally {
                batch.crops.forEach { it.release() }
            }
            i = batch.next
        }

        return BatchRecognition(
            results = allResults,
            inputShapes = recInputShapes,
            perLineMs = perLineRecMs,
            preprocessMs = totalRecPreMs,
            inferenceMs = totalRecInfMs,
            postprocessMs = totalRecPostMs,
            timeMs = totalRecMs,
        )
    }

    private fun buildBatch(
        srcMat: org.opencv.core.Mat,
        sortedBoxes: List<com.paddle.ocr.model.OCRBox>,
        start: Int,
        batchSize: Int,
    ): CropBatch {
        val crops = mutableListOf<org.opencv.core.Mat>()
        val boxIndices = mutableListOf<Int>()
        var next = start
        while (next < sortedBoxes.size && crops.size < batchSize) {
            val crop = QuadTextCrop.crop(srcMat, sortedBoxes[next])
            if (crop.rows() > 0 && crop.cols() > 0) {
                crops.add(crop)
                boxIndices.add(next)
            } else {
                crop.release()
            }
            next++
        }
        return CropBatch(crops, boxIndices, next)
    }

    private fun appendRecognizedTexts(
        batchResult: RecognitionEngine.RecognitionResult,
        boxIndices: List<Int>,
        sortedBoxes: List<com.paddle.ocr.model.OCRBox>,
        allResults: MutableList<OCRResult>,
    ) {
        for (j in batchResult.texts.indices) {
            val boxIdx = boxIndices[j]
            val (text, confidence) = batchResult.texts[j]
            if (confidence >= config.recScoreThresh) {
                allResults.add(
                    OCRResult(
                        box = sortedBoxes[boxIdx],
                        text = text,
                        confidence = confidence,
                    )
                )
            }
        }
    }

    fun release() {
        sessionManager.release()
    }
}
