package com.emoreply.poc.core

import android.content.Context
import android.graphics.Color
import com.emoreply.poc.store.UxSettings

/**
 * T01254 FR-10.2：主题预设（强调色 seed 表）。
 *
 * 每个预设 = id → (显示名, 强调色 seed)。在 light()/dark(amoled) 的基础 token 之上，
 * 仅覆盖 accent/iconActive 两个强调色 token（两者语义等价：主强调色 = 选中态图标色）。
 * 默认蓝与内置 accent（#2563EB）一致，未选其它预设时视觉零变化。
 */
val THEME_PRESETS: Map<String, Pair<String, Int>> = linkedMapOf(
    "default" to ("默认蓝" to Color.parseColor(DEFAULT_ACCENT_HEX)),
    "brand" to ("品牌青绿" to Color.parseColor("#14B8A6")),
    "nord" to ("Nord" to Color.parseColor("#88C0D0")),
    "monokai" to ("Monokai" to Color.parseColor("#AE81FF")),
    "rose" to ("玫红" to Color.parseColor("#F43F5E")),
    "warmOrange" to ("暖橙" to Color.parseColor("#F97316")),
    "purple" to ("紫" to Color.parseColor("#8B5CF6")),
)

/** 内置默认强调色（T01122 既有蓝；主题预设 default 与回落路径共用）。 */
const val DEFAULT_ACCENT_HEX = "#2563EB"

/**
 * T01158 FR-9.1：键盘面板配色（亮/暗两套，AMOLED 叠加纯黑）。
 *
 * IME 的界面在代码里构建（无 layout xml），无法靠 `values-night` 自动切换——
 * 因此把色值集中到一处，由 [uxTheme] 依据设置返回，视图构建与重绘都取这里的值。
 */
data class UxTheme(
    val bg: Int,
    val cardBg: Int,
    val textPrimary: Int,
    val textSecondary: Int,
    val accent: Int,
    val iconNormal: Int,
    val iconActive: Int,
    val chipBg: Int,
    val chipFg: Int,
    // PRD TH-01：在原有 9 个运行时字段之上补齐语义令牌，保持旧字段兼容。
    val surfaceVariant: Int,
    val onAccent: Int,
    val border: Int,
    val success: Int,
    val warning: Int,
    val danger: Int,
    val focus: Int,
) {
    /** 语义别名：surface = cardBg，便于新组件按令牌名取色。 */
    val surface: Int get() = cardBg

    /**
     * TH-02：强调色作为小字号文字色时的可读版本。
     *
     * accent 本身保留 seed（用于填充底/描边等），文字必须按 surfaceVariant 对比度
     * 至少 4.5:1 重新推导；否则暖橙、青绿、Nord 等浅 seed 在浅色主题上不可读。
     */
    val accentText: Int get() = ensureContrast(accent, surfaceVariant, 4.5)

    companion object {
        /** 亮色主文本/图标色（T01122/T01128 既有配色，light() 内多处共用）。 */
        private val LIGHT_TEXT = Color.parseColor("#374151")

        /** 内置默认强调色（T01122 既有蓝；THEME_PRESETS default 与回落路径共用）。 */
        private val DEFAULT_ACCENT = Color.parseColor(DEFAULT_ACCENT_HEX)

        /** 亮色：沿用 T01122/T01128 既有配色（#F4F6FA 底 / 白卡片 / 蓝强调）。 */
        fun light() = UxTheme(
            bg = Color.parseColor("#F4F6FA"),
            cardBg = Color.WHITE,
            textPrimary = LIGHT_TEXT,
            textSecondary = Color.parseColor("#6B7280"),
            accent = DEFAULT_ACCENT,
            iconNormal = LIGHT_TEXT,
            iconActive = DEFAULT_ACCENT,
            chipBg = Color.parseColor("#E5E7EB"),
            chipFg = LIGHT_TEXT,
            surfaceVariant = Color.parseColor("#EEF1F6"),
            onAccent = Color.WHITE,
            border = Color.parseColor("#D1D5DB"),
            success = Color.parseColor("#3B6D11"),
            warning = Color.parseColor("#854F0B"),
            danger = Color.parseColor("#A32D2D"),
            focus = Color.parseColor("#1D4ED8"),
        )

        /** 暗色：底不发灰；AMOLED 档位下背景与卡片取纯黑/近黑。 */
        fun dark(amoled: Boolean) = UxTheme(
            bg = Color.parseColor(if (amoled) "#000000" else "#101418"),
            cardBg = Color.parseColor(if (amoled) "#0B0E12" else "#1C2128"),
            textPrimary = Color.parseColor("#E5E7EB"),
            textSecondary = Color.parseColor("#9CA3AF"),
            accent = Color.parseColor("#7DA2FF"),
            iconNormal = Color.parseColor("#9CA3AF"),
            iconActive = Color.parseColor("#7DA2FF"),
            chipBg = Color.parseColor(if (amoled) "#111827" else "#1F2937"),
            chipFg = Color.parseColor("#D1D5DB"),
            surfaceVariant = Color.parseColor(if (amoled) "#111827" else "#232A35"),
            onAccent = Color.parseColor("#0B1220"),
            border = Color.parseColor("#2C3444"),
            success = Color.parseColor("#34D399"),
            warning = Color.parseColor("#FBBF24"),
            danger = Color.parseColor("#F87171"),
            focus = Color.parseColor("#A5C8FF"),
        )
    }
}

/**
 * T01253 FR-10.1：Material You 动态取色——从壁纸提取强调色 seed。
 *
 * 仅 Android 12（API 31）及以上支持 [android.app.WallpaperManager.getWallpaperColors]；
 * API<31 或开关关闭、或取色异常时一律返回 null。⚠ Android 12/13 真机取色未实测——
 * 本机无 API 31 设备，此处只能保证编译通过 + 逻辑回落正确。
 */
fun dynamicAccent(context: Context): Int? {
    if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.S) return null
    if (!UxSettings.dynamicColor(context)) return null
    return runCatching {
        android.app.WallpaperManager.getInstance(context)
            .getWallpaperColors(android.app.WallpaperManager.FLAG_SYSTEM)
            ?.primaryColor?.toArgb()
    }.getOrNull()
}

/**
 * 按当前设置取配色（暗色 + AMOLED + 主题预设 + 动态取色 + 自定义强调色）。
 *
 * 优先级：动态取色取到壁纸 seed → 用自定义强调色（单色，亮/暗共用）→ 用选中预设的
 * 强调色 seed → 默认蓝。无论哪条路径，都在 light()/dark(amoled) 基础上覆盖
 * accent/iconActive，并按 seed 重新计算 onAccent/focus 以保证对比度；其余 token
 * （bg/cardBg/text/iconNormal/chip）保持 FR-9.1 原有逻辑不变。候选选中态、图标激活态、
 * 理由标签、模板条全部取 ux.accent/ux.iconActive，故自定义色一处生效、多态联动。
 */
/** 强调色 seed 解析：动态取色 > 自定义色 > 选中预设 > 默认蓝（四级回落，均可能为空）。 */
private fun accentSeed(context: Context, custom: Int?): Int {
    val presetSeed = THEME_PRESETS[UxSettings.themePreset(context)]?.second
    return dynamicAccent(context)
        ?: custom
        ?: presetSeed
        ?: Color.parseColor(DEFAULT_ACCENT_HEX)
}

fun uxTheme(context: Context): UxTheme {
    val base = if (UxSettings.isDarkActive(context)) UxTheme.dark(UxSettings.amoled(context)) else UxTheme.light()
    // T01264 FR-10.3：自定义强调色（非法 hex 解析失败回落下一级）
    val custom = UxSettings.customAccent(context)
        .takeIf { it.isNotBlank() }
        ?.let { runCatching { Color.parseColor(it) }.getOrNull() }
    val seed = accentSeed(context, custom)
    // PRD TH-01：强调色可以是任意 seed；onAccent/focus 不能继续沿用固定白/蓝，
    // 必须按 seed 实时计算对比度，否则黄/青等浅强调色上的文字与焦点环会不可读。
    return base.copy(
        accent = seed,
        iconActive = ensureContrast(seed, base.bg, 3.0),
        onAccent = readableOn(seed),
        focus = ensureContrast(seed, base.surfaceVariant, 3.0),
    )
}

/** WCAG 相对亮度（0.0–1.0）。 */
private fun relativeLuminance(color: Int): Double {
    fun channel(v: Int): Double {
        val c = v / 255.0
        return if (c <= 0.03928) c / 12.92 else Math.pow((c + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * channel(Color.red(color)) +
        0.7152 * channel(Color.green(color)) +
        0.0722 * channel(Color.blue(color))
}

/** WCAG 对比度（1.0–21.0）。 */
private fun contrastRatio(a: Int, b: Int): Double {
    val la = relativeLuminance(a)
    val lb = relativeLuminance(b)
    val lighter = maxOf(la, lb)
    val darker = minOf(la, lb)
    return (lighter + 0.05) / (darker + 0.05)
}

/** 在给定背景色上选黑/白中对比度更高的前景色。 */
private fun readableOn(background: Int): Int =
    if (contrastRatio(Color.BLACK, background) >= contrastRatio(Color.WHITE, background)) {
        Color.BLACK
    } else {
        Color.WHITE
    }

/** 把颜色向黑/白渐变到至少满足 [minRatio]，用于焦点环等必须可见的描边色。 */
private fun ensureContrast(color: Int, background: Int, minRatio: Double): Int {
    if (contrastRatio(color, background) >= minRatio) return color
    val target = if (relativeLuminance(background) > 0.5) Color.BLACK else Color.WHITE
    var low = 0.0
    var high = 1.0
    repeat(12) {
        val mid = (low + high) / 2
        if (contrastRatio(blend(color, target, mid), background) >= minRatio) {
            high = mid
        } else {
            low = mid
        }
    }
    return blend(color, target, high)
}

/** 线性混合两色，[fraction]=0 返回 [from]，=1 返回 [to]。 */
private fun blend(from: Int, to: Int, fraction: Double): Int {
    fun channel(a: Int, b: Int) = (a + (b - a) * fraction).toInt().coerceIn(0, 255)
    return Color.rgb(
        channel(Color.red(from), Color.red(to)),
        channel(Color.green(from), Color.green(to)),
        channel(Color.blue(from), Color.blue(to)),
    )
}

/**
 * T01250 FR-9.3：候选理由 → 4 类分类标签（候选卡片右侧常驻展示）。
 *
 * 关键词命中即归类；命中顺序即优先级（越靠前越早返回）。无命中回落到「情感共鸣」兜底，
 * 保证每条候选恰好有一个标签——理由文本本身仍完整保留在小字区，标签只做快速语义分类。
 */
fun tagRationale(rationale: String): String {
    val tag =
        when {
            rationale.contains("共情") || rationale.contains("安慰") ||
                rationale.contains("情绪") || rationale.contains("感受") ||
                rationale.contains("体谅") || rationale.contains("倾听") ||
                rationale.contains("理解") -> "情感共鸣"
            rationale.contains("建议") || rationale.contains("可以") ||
                rationale.contains("下一步") || rationale.contains("试着") ||
                rationale.contains("添加") || rationale.contains("记得") -> "行动建议"
            rationale.contains("边界") || rationale.contains("拒绝") ||
                rationale.contains("分寸") || rationale.contains("婉拒") ||
                rationale.contains("保持距离") || rationale.contains("不越界") ||
                rationale.contains("不打扰") -> "边界保持"
            rationale.contains("幽默") || rationale.contains("调侃") ||
                rationale.contains("玩笑") || rationale.contains("化解尴尬") -> "幽默化解"
            else -> "情感共鸣"
        }
    return tag
}
