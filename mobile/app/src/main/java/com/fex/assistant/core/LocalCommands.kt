package com.fex.assistant.core

import com.fex.assistant.service.FeXAccessibilityService

/**
 * Commands that run on the phone itself through the accessibility service.
 * Returns a reply string when handled, or null when the PC should handle the text.
 */
object LocalCommands {

    fun handle(text: String): String? {
        val service = FeXAccessibilityService.instance ?: return null
        val clean = text.trim()
        val lower = clean.lowercase()

        return when {
            lower == "back" || lower == "go back" -> {
                service.pressBack()
                "Back."
            }
            lower == "home" || lower == "go home" -> {
                service.pressHome()
                "Home."
            }
            lower == "recents" || lower == "recent apps" || lower == "show recent apps" -> {
                service.pressRecents()
                "Recent apps."
            }
            lower.startsWith("scroll down") -> {
                service.scrollForward(readAmount(lower))
                "Scrolled down."
            }
            lower.startsWith("scroll up") -> {
                service.scrollBackward(readAmount(lower))
                "Scrolled up."
            }
            lower.startsWith("tap ") -> {
                val label = clean.substring(4).trim()
                if (service.tapText(label)) "Tapped \"$label\"." else "I could not find \"$label\" on the screen."
            }
            lower.startsWith("read screen") || lower == "what is on screen" -> {
                val text = service.readScreenText().take(280)
                if (text.isBlank()) "The screen looks empty." else "On screen: $text"
            }
            else -> null
        }
    }

    private fun readAmount(lower: String): Int {
        val digits = Regex("(\\d+)").find(lower)?.groupValues?.get(1)?.toIntOrNull() ?: 1
        return digits.coerceIn(1, 5)
    }
}
