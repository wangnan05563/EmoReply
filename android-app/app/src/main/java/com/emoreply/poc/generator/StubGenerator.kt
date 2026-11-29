package com.emoreply.poc.generator

import com.emoreply.poc.core.PromptBundle

/**
 * 概念验证期的确定性生成桩。
 *
 * 真机验收只考核「捕获 → 候选 → 注入」链路是否打通，生成质量不在 M1 考核范围内，
 * 因此不接云端 LLM——同时也避免把 API Key 带进验证包。
 *
 * 输出仍按线上「正文|理由」协议带理由，使离线/无 Key 时也能验收候选卡的理由行、
 * 标签分类与长理由展开，而不是在 UI 里留一条永远不会出现的分支。
 */
object StubGenerator {

    fun generate(prompt: PromptBundle): List<String> {
        val current = prompt.current.substringAfter("：", "")
        return when {
            current.contains("？") || current.contains("?") -> listOf(
                "好的，我看一下，晚点回复你哈|理由：对方抛出了问题，先明确表示会看、会回，既接住问题又给出等待预期",
                "收到，我想想再回你～|理由：语气轻松，不逼对方继续聊，也给彼此留出缓冲",
            )
            current.contains("谢谢") || current.contains("感谢") -> listOf(
                "不客气～|理由：简短回应，保持亲近不生硬，避免把感谢变成客套来回",
            )
            else -> listOf(
                "收到，谢谢～|理由：先确认收到并表达感谢，让对方知道信息已经送达，同时保持轻松自然的语气，不把日常对话变成客套的来回",
                "好嘞，知道了|理由：简洁确认，不拖泥带水，适合日常事务型沟通",
            )
        }
    }
}