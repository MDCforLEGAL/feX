package com.fex.assistant.service

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Hands-free UI control: taps, scrolls, global navigation and screen reading.
 * Every action only runs when the user asks for it in feX.
 */
class FeXAccessibilityService : AccessibilityService() {

    override fun onServiceConnected() {
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        super.onDestroy()
        if (instance === this) instance = null
    }

    fun pressBack() {
        performGlobalAction(GLOBAL_ACTION_BACK)
    }

    fun pressHome() {
        performGlobalAction(GLOBAL_ACTION_HOME)
    }

    fun pressRecents() {
        performGlobalAction(GLOBAL_ACTION_RECENTS)
    }

    fun scrollForward(times: Int = 1) {
        repeat(times.coerceIn(1, 5)) {
            val list = findScrollable(rootInActiveWindow) ?: rootInActiveWindow
            list?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
        }
    }

    fun scrollBackward(times: Int = 1) {
        repeat(times.coerceIn(1, 5)) {
            val list = findScrollable(rootInActiveWindow) ?: rootInActiveWindow
            list?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD)
        }
    }

    /** Find a visible label and click it or its clickable parent. */
    fun tapText(label: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val matches = root.findAccessibilityNodeInfosByText(label)
        for (node in matches) {
            if (click(node)) return true
        }
        return tapByCoordinates(root, label)
    }

    private fun click(node: AccessibilityNodeInfo?): Boolean {
        var current = node
        var depth = 0
        while (current != null && depth < 6) {
            if (current.isClickable && current.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
            current = current.parent
            depth += 1
        }
        return false
    }

    /** Fallback: use the element centre with a real tap gesture. */
    private fun tapByCoordinates(root: AccessibilityNodeInfo, label: String): Boolean {
        val target = root.findAccessibilityNodeInfosByText(label).firstOrNull() ?: return false
        val bounds = android.graphics.Rect()
        target.getBoundsInScreen(bounds)
        if (bounds.width() <= 0 || bounds.height() <= 0) return false
        val path = Path().apply { moveTo(bounds.exactCenterX(), bounds.exactCenterY()) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 60))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun findScrollable(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        node ?: return null
        if (node.isScrollable) return node
        for (index in 0 until node.childCount) {
            val found = findScrollable(node.getChild(index))
            if (found != null) return found
        }
        return null
    }

    /** Visible text of the current screen, limited in size. */
    fun readScreenText(): String {
        val builder = StringBuilder()
        collect(rootInActiveWindow, builder, 0)
        return builder.toString().replace(Regex("\\s+"), " ").trim()
    }

    private fun collect(node: AccessibilityNodeInfo?, builder: StringBuilder, depth: Int) {
        node ?: return
        if (depth > 30 || builder.length > 1200) return
        node.text?.toString()?.takeIf { it.isNotBlank() }?.let {
            builder.append(it).append(". ")
        }
        for (index in 0 until node.childCount) {
            collect(node.getChild(index), builder, depth + 1)
        }
    }

    companion object {
        @Volatile
        var instance: FeXAccessibilityService? = null
            private set

        val isRunning: Boolean get() = instance != null
    }
}
