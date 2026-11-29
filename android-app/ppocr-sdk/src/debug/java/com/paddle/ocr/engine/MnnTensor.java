package com.paddle.ocr.engine;

/** MNN 单次前向的输出张量。shape 为 MNN 运行后的逻辑维度。 */
public final class MnnTensor {
    public final float[] data;
    public final long[] shape;

    public MnnTensor(float[] data, long[] shape) {
        this.data = data;
        this.shape = shape;
    }
}
