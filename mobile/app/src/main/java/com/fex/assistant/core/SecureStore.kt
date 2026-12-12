package com.fex.assistant.core

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * API keys are encrypted with a key that lives in the Android Keystore.
 * Only the ciphertext is written to preferences. The key never reaches a log.
 */
object SecureStore {

    private const val ALIAS = "fex-ai-key"
    private const val STORE = "AndroidKeyStore"
    private const val PREFS = "fex_secure"
    private const val ENTRY = "ai_api_key"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val GCM_TAG_BITS = 128

    private fun key(): SecretKey {
        val keyStore = KeyStore.getInstance(STORE).apply { load(null) }
        (keyStore.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    fun save(context: Context, value: String): Boolean {
        if (value.isBlank()) {
            clear(context)
            return true
        }
        return runCatching {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            val packed = ByteArray(cipher.iv.size + encrypted.size)
            cipher.iv.copyInto(packed)
            encrypted.copyInto(packed, cipher.iv.size)
            preferences(context).edit()
                .putString(ENTRY, Base64.encodeToString(packed, Base64.NO_WRAP))
                .apply()
            true
        }.getOrElse {
            CrashLogger.logError("could not store the API key", it)
            false
        }
    }

    fun load(context: Context): String? {
        val stored = preferences(context).getString(ENTRY, null) ?: return null
        return runCatching {
            val packed = Base64.decode(stored, Base64.NO_WRAP)
            val iv = packed.copyOfRange(0, 12)
            val data = packed.copyOfRange(12, packed.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(GCM_TAG_BITS, iv))
            String(cipher.doFinal(data), Charsets.UTF_8)
        }.getOrElse {
            CrashLogger.logError("could not read the API key", it)
            clear(context)
            null
        }
    }

    fun has(context: Context): Boolean = !load(context).isNullOrBlank()

    fun clear(context: Context) {
        preferences(context).edit().remove(ENTRY).apply()
    }

    private fun preferences(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Masked hint for the settings screen. */
    fun maskedHint(context: Context): String {
        val value = load(context) ?: return "not set"
        return if (value.length <= 4) "saved" else "saved (…${value.takeLast(4)})"
    }
}
