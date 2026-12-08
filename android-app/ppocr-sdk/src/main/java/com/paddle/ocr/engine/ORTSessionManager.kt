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

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import com.paddle.ocr.EngineConfig
import com.paddle.ocr.model.OCRError
import java.nio.FloatBuffer

private const val ENV_NOT_INITIALIZED = "Environment not initialized"

/**
 * OCR 推理后端的最小接口。默认实现是 ONNX Runtime；MNN 是 T06087 的体积/性能实验后端。
 * 预处理、后处理仍由 ppocr-sdk 的 Kotlin 代码完成。
 */
interface OcrSessionManager {
    val coldLoadTimeMs: Long

    fun loadModels(detAssetPath: String, recAssetPath: String)

    fun runDetection(input: FloatArray, shape: LongArray): Pair<FloatArray, LongArray>

    fun runRecognition(input: FloatArray, shape: LongArray): Pair<FloatArray, LongArray>

    fun release()
}

class ORTSessionManager(
    private val context: Context,
    private val config: EngineConfig,
) : OcrSessionManager {
    private var env: OrtEnvironment? = null
    private var detSession: OrtSession? = null
    private var recSession: OrtSession? = null
    private var detInputName: String = "x"
    private var recInputName: String = "x"
    override var coldLoadTimeMs: Long = 0
        private set

    override fun loadModels(detAssetPath: String, recAssetPath: String) {
        val loadStart = System.currentTimeMillis()
        env = OrtEnvironment.getEnvironment()
        val opts = OrtSession.SessionOptions().apply {
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
            setIntraOpNumThreads(config.numThreads)
        }
        try {
            val ortEnv = env ?: throw OCRError.ModelLoadFailed("OCR", Exception(ENV_NOT_INITIALIZED))
            val detBytes = readModelAsset(detAssetPath)
            val recBytes = readModelAsset(recAssetPath)
            try {
                detSession = ortEnv.createSession(detBytes, opts)
            } catch (t: Throwable) {
                throw OCRError.ModelLoadFailed("detection", t)
            }
            try {
                recSession = ortEnv.createSession(recBytes, opts)
            } catch (t: Throwable) {
                detSession?.close()
                detSession = null
                throw OCRError.ModelLoadFailed("recognition", t)
            }

            detInputName = try {
                detSession!!.inputNames.iterator().next()
            } catch (t: Throwable) {
                throw OCRError.ModelLoadFailed("detection", t)
            }
            recInputName = try {
                recSession!!.inputNames.iterator().next()
            } catch (t: Throwable) {
                throw OCRError.ModelLoadFailed("recognition", t)
            }
            coldLoadTimeMs = System.currentTimeMillis() - loadStart
        } finally {
            opts.close()
        }
    }

    override fun runDetection(input: FloatArray, shape: LongArray): Pair<FloatArray, LongArray> {
        val session = detSession
            ?: throw OCRError.ModelLoadFailed("detection", Exception("Session not initialized"))
        val ortEnv = env
            ?: throw OCRError.ModelLoadFailed("detection", Exception(ENV_NOT_INITIALIZED))
        return runSession(ortEnv, session, detInputName, input, shape, "detection")
    }

    override fun runRecognition(input: FloatArray, shape: LongArray): Pair<FloatArray, LongArray> {
        val session = recSession
            ?: throw OCRError.ModelLoadFailed("recognition", Exception("Session not initialized"))
        val ortEnv = env
            ?: throw OCRError.ModelLoadFailed("recognition", Exception(ENV_NOT_INITIALIZED))
        return runSession(ortEnv, session, recInputName, input, shape, "recognition")
    }

    override fun release() {
        try {
            detSession?.close()
        } finally {
            detSession = null
            try {
                recSession?.close()
            } finally {
                recSession = null
                env = null
            }
        }
    }

    private fun readModelAsset(assetPath: String): ByteArray {
        return try {
            context.assets.open(assetPath).use { it.readBytes() }
        } catch (t: Throwable) {
            throw OCRError.ModelNotFound(assetPath, t)
        }
    }

    private fun runSession(
        ortEnv: OrtEnvironment,
        session: OrtSession,
        inputName: String,
        input: FloatArray,
        shape: LongArray,
        modelName: String,
    ): Pair<FloatArray, LongArray> {
        val tensor = try {
            OnnxTensor.createTensor(ortEnv, FloatBuffer.wrap(input), shape)
        } catch (t: Throwable) {
            throw OCRError.InferenceFailed(modelName, t)
        }
        val result = runInference(session, inputName, tensor, modelName)

        return try {
            extractOutput(session, result, modelName)
        } catch (t: Throwable) {
            throw OCRError.InferenceFailed(modelName, t)
        } finally {
            result.close()
        }
    }

    private fun runInference(
        session: OrtSession,
        inputName: String,
        tensor: OnnxTensor,
        modelName: String,
    ): OrtSession.Result = try {
        session.run(mapOf(inputName to tensor))
    } catch (t: Throwable) {
        throw OCRError.InferenceFailed(modelName, t)
    } finally {
        tensor.close()
    }

    private fun extractOutput(
        session: OrtSession,
        result: OrtSession.Result,
        modelName: String,
    ): Pair<FloatArray, LongArray> {
        val outputName = session.outputNames.iterator().next()
        val ortValue = result.get(outputName).orElseThrow { Exception("No output tensor found for $modelName") }
        val outputTensor = ortValue as? OnnxTensor
            ?: throw Exception("Output of $modelName is not an ONNX tensor")
        return Pair(copyFloatBuffer(outputTensor.floatBuffer), outputTensor.info.shape)
    }

    private fun copyFloatBuffer(buffer: FloatBuffer): FloatArray {
        val duplicate = buffer.duplicate()
        duplicate.rewind()
        val output = FloatArray(duplicate.remaining())
        for (index in output.indices) {
            output[index] = duplicate[index]
        }
        return output
    }
}
