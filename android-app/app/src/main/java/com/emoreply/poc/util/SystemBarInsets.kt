package com.emoreply.poc.util

import android.view.View
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * T06841：edge-to-edge 下把系统安全区让给根布局（等价 Web 的 env(safe-area-inset-*)）。
 *
 * - 原始 padding 只读取一次，insets 叠加其上；旋转、分屏、软键盘反复回调都不会累加。
 * - 顶部/左右取 systemBars + displayCutout：状态栏、导航栏与横屏刘海都不再遮挡。
 * - 底部取 systemBars 与 ime 的较大值：软键盘弹出以键盘高度为准，收起后回到导航栏高度。
 */
fun View.applySystemBarInsetsPadding() {
    val base = intArrayOf(paddingLeft, paddingTop, paddingRight, paddingBottom)
    ViewCompat.setOnApplyWindowInsetsListener(this) { view, insets ->
        val bars = insets.getInsets(
            WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
        )
        val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
        view.setPadding(
            base[0] + bars.left,
            base[1] + bars.top,
            base[2] + bars.right,
            base[3] + maxOf(bars.bottom, ime.bottom),
        )
        // 原样下传，子控件（如 TextInputLayout）仍可自行消费剩余 insets
        insets
    }
    ViewCompat.requestApplyInsets(this)
}
