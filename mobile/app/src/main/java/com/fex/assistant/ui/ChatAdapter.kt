package com.fex.assistant.ui

import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.LinearLayout
import android.widget.TextView
import com.fex.assistant.R
import com.fex.assistant.core.ChatMessage
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Chat list: quiet bubbles, one accent line for the source. */
class ChatAdapter(private val context: Context) : BaseAdapter() {

    private val items = mutableListOf<ChatMessage>()
    private val timeFormat = SimpleDateFormat("HH:mm", Locale.getDefault())
    private val density = context.resources.displayMetrics.density

    fun submit(messages: List<ChatMessage>) {
        items.clear()
        items.addAll(messages)
        notifyDataSetChanged()
    }

    override fun getCount(): Int = items.size

    override fun getItem(position: Int): ChatMessage = items[position]

    override fun getItemId(position: Int): Long = position.toLong()

    override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
        val message = items[position]
        val isUser = message.role == "user"
        val isSystem = message.role == "system"

        val bubble = if (convertView is TextView) convertView else TextView(context).apply {
            setTextColor(context.getColor(R.color.text))
            textSize = 14.5f
            setLineSpacing(0f, 1.15f)
            setPadding(dp(13), dp(9), dp(13), dp(9))
        }

        bubble.text = message.text
        bubble.background = GradientDrawable().apply {
            cornerRadius = dp(11).toFloat()
            setColor(context.getColor(when {
                isUser -> R.color.bubble_user
                isSystem -> R.color.surface
                else -> R.color.bubble_bot
            }))
            setStroke(dp(1).coerceAtLeast(1), context.getColor(if (isUser) R.color.line else R.color.line_soft))
        }
        bubble.setTextColor(
            context.getColor(if (isSystem) R.color.text_dim else R.color.text)
        )

        val wrapper = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = when {
                isUser -> Gravity.END
                else -> Gravity.START
            }
            setPadding(0, dp(2), 0, dp(2))
        }
        val layout = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ).apply { gravity = if (isUser) Gravity.END else Gravity.START }
        wrapper.addView(bubble, layout)

        val stamp = TextView(context).apply {
            text = "${timeFormat.format(Date(message.ts))} · ${message.origin}"
            textSize = 10.5f
            setTextColor(context.getColor(R.color.text_faint))
            setPadding(dp(4), dp(3), dp(4), 0)
            gravity = if (isUser) Gravity.END else Gravity.START
        }
        wrapper.addView(stamp, layout)
        return wrapper
    }

    private fun dp(value: Int): Int = (value * density).toInt()
}
