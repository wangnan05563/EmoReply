package com.paddle.ocr.engine;

/**
 * MNN 3.6.2 JNI 入口。仅供 ppocr-sdk 的 MNN 后端实验使用，默认 ORT 路径不会加载它。
 */
public final class MnnNative {
    static {
        System.loadLibrary("mnnjni");
    }

    private MnnNative() {
    }

    public static native long create(byte[] modelBytes, int threads);

    public static native MnnTensor run(long handle, float[] input, int[] shape);

    public static native void release(long handle);
}
