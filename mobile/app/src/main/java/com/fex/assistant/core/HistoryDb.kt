package com.fex.assistant.core

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID

data class ChatMessage(
    val id: String,
    val role: String,
    val text: String,
    val origin: String,
    val source: String,
    val ts: Long,
)

/** Local conversation history. Survives restarts and works offline. */
class HistoryDb(context: Context) : SQLiteOpenHelper(context.applicationContext, NAME, null, VERSION) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE messages (
                id TEXT PRIMARY KEY,
                role TEXT NOT NULL,
                text TEXT NOT NULL,
                origin TEXT NOT NULL,
                source TEXT NOT NULL,
                ts INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX idx_messages_ts ON messages (ts)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        db.execSQL("DROP TABLE IF EXISTS messages")
        onCreate(db)
    }

    @Synchronized
    fun insert(message: ChatMessage): ChatMessage {
        val values = ContentValues().apply {
            put("id", message.id)
            put("role", message.role)
            put("text", message.text)
            put("origin", message.origin)
            put("source", message.source)
            put("ts", message.ts)
        }
        writableDatabase.insertWithOnConflict("messages", null, values, SQLiteDatabase.CONFLICT_REPLACE)
        return message
    }

    @Synchronized
    fun add(role: String, text: String, origin: String = Protocol.FROM_MOBILE, source: String = "text"): ChatMessage =
        insert(ChatMessage(UUID.randomUUID().toString(), role, text, origin, source, System.currentTimeMillis()))

    /** Newest messages first, returned in reading order. */
    @Synchronized
    fun recent(limit: Int = 200): List<ChatMessage> {
        val list = mutableListOf<ChatMessage>()
        readableDatabase.query(
            "messages", null, null, null, null, null, "ts DESC", limit.toString()
        ).use { cursor ->
            while (cursor.moveToNext()) {
                list.add(
                    ChatMessage(
                        cursor.getString(cursor.getColumnIndexOrThrow("id")),
                        cursor.getString(cursor.getColumnIndexOrThrow("role")),
                        cursor.getString(cursor.getColumnIndexOrThrow("text")),
                        cursor.getString(cursor.getColumnIndexOrThrow("origin")),
                        cursor.getString(cursor.getColumnIndexOrThrow("source")),
                        cursor.getLong(cursor.getColumnIndexOrThrow("ts")),
                    )
                )
            }
        }
        return list.reversed()
    }

    @Synchronized
    fun search(query: String, limit: Int = 100): List<ChatMessage> {
        if (query.isBlank()) return recent(limit)
        val list = mutableListOf<ChatMessage>()
        readableDatabase.query(
            "messages", null, "text LIKE ?", arrayOf("%$query%"), null, null, "ts DESC", limit.toString()
        ).use { cursor ->
            while (cursor.moveToNext()) {
                list.add(
                    ChatMessage(
                        cursor.getString(cursor.getColumnIndexOrThrow("id")),
                        cursor.getString(cursor.getColumnIndexOrThrow("role")),
                        cursor.getString(cursor.getColumnIndexOrThrow("text")),
                        cursor.getString(cursor.getColumnIndexOrThrow("origin")),
                        cursor.getString(cursor.getColumnIndexOrThrow("source")),
                        cursor.getLong(cursor.getColumnIndexOrThrow("ts")),
                    )
                )
            }
        }
        return list.reversed()
    }

    @Synchronized
    fun clear() {
        writableDatabase.delete("messages", null, null)
    }

    companion object {
        private const val NAME = "fex.db"
        private const val VERSION = 1
        private var instance: HistoryDb? = null

        fun get(context: Context): HistoryDb =
            instance ?: synchronized(this) {
                instance ?: HistoryDb(context).also { instance = it }
            }
    }
}
