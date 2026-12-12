package com.fex.assistant.ui

import android.Manifest
import android.app.Activity
import android.app.role.RoleManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import com.fex.assistant.R
import com.fex.assistant.core.CrashLogger
import com.fex.assistant.core.Discovery
import com.fex.assistant.core.FexClient
import com.fex.assistant.core.GitHubReporter
import com.fex.assistant.core.Prefs
import com.fex.assistant.service.AgentService
import com.fex.assistant.voice.Tts

/** Pairing, permissions, onboarding and error reporting. */
class SettingsActivity : Activity() {

    private lateinit var prefs: Prefs
    private lateinit var tts: Tts

    private lateinit var fieldHost: EditText
    private lateinit var fieldMac: EditText
    private lateinit var fieldCode: EditText
    private lateinit var fieldRepo: EditText
    private lateinit var fieldToken: EditText
    private lateinit var labelStatus: TextView
    private lateinit var labelLog: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)

        prefs = Prefs(this)
        tts = Tts(this)

        fieldHost = findViewById(R.id.field_host)
        fieldMac = findViewById(R.id.field_mac)
        fieldCode = findViewById(R.id.field_code)
        fieldRepo = findViewById(R.id.field_repo)
        fieldToken = findViewById(R.id.field_token)
        labelStatus = findViewById(R.id.label_status)
        labelLog = findViewById(R.id.label_log)

        fieldHost.setText(prefs.host ?: "")
        fieldMac.setText(prefs.mac ?: "")
        fieldRepo.setText(prefs.githubRepo)
        fieldToken.setText(prefs.githubToken ?: "")

        findViewById<CheckBox>(R.id.toggle_wake).isChecked = prefs.wakeWord
        findViewById<CheckBox>(R.id.toggle_tts).isChecked = prefs.speakReplies
        findViewById<CheckBox>(R.id.toggle_boot).isChecked = prefs.startOnBoot
        findViewById<CheckBox>(R.id.toggle_autoreport).isChecked = prefs.autoReport

        findViewById<Button>(R.id.btn_discover).setOnClickListener { findPc() }
        findViewById<Button>(R.id.btn_pair).setOnClickListener { pair() }
        findViewById<Button>(R.id.btn_test_voice).setOnClickListener { speakTest() }
        findViewById<Button>(R.id.btn_assistant).setOnClickListener { requestAssistantRole() }
        findViewById<Button>(R.id.btn_accessibility).setOnClickListener {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            labelStatus.text = "Turn on “feX hands-free control”, then come back."
        }
        findViewById<Button>(R.id.btn_battery).setOnClickListener { requestBatteryExemption() }
        findViewById<Button>(R.id.btn_report).setOnClickListener { reportError() }

        findViewById<TextView>(R.id.label_version).text =
            "feX ${com.fex.assistant.BuildConfig.VERSION_NAME} · protocol 1 · local network only"
        labelLog.text = "Logs: ${CrashLogger.dir().absolutePath}"

        labelStatus.text = when (FexClient.state) {
            FexClient.State.CONNECTED -> "Connected to ${prefs.pcName ?: prefs.host}"
            FexClient.State.NEEDS_PAIRING -> "Found the PC. Enter the code from the PC screen."
            else -> "Not connected yet."
        }
    }

    override fun onPause() {
        super.onPause()
        prefs.host = fieldHost.text.toString().trim().ifBlank { null }
        prefs.mac = fieldMac.text.toString().trim().ifBlank { null }?.let { com.fex.assistant.core.Wol.normalizeMac(it) }
        prefs.githubRepo = fieldRepo.text.toString().trim().ifBlank { Prefs.DEFAULT_REPO }
        prefs.githubToken = fieldToken.text.toString().trim().ifBlank { null }
        prefs.wakeWord = findViewById<CheckBox>(R.id.toggle_wake).isChecked
        prefs.speakReplies = findViewById<CheckBox>(R.id.toggle_tts).isChecked
        prefs.startOnBoot = findViewById<CheckBox>(R.id.toggle_boot).isChecked
        prefs.autoReport = findViewById<CheckBox>(R.id.toggle_autoreport).isChecked

        if (prefs.wakeWord) {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                AgentService.start(this)
            } else {
                requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_MIC)
            }
        } else {
            AgentService.stop(this)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        tts.shutdown()
    }

    private fun findPc() {
        labelStatus.text = "Searching your network…"
        Thread {
            val found = Discovery.discover()
            runOnUiThread {
                if (found == null) {
                    labelStatus.text = "No PC found. Check that both devices are on the same Wi-Fi and the agent runs."
                    return@runOnUiThread
                }
                fieldHost.setText(found.host)
                prefs.host = found.host
                prefs.port = found.port
                found.mac?.let {
                    fieldMac.setText(it)
                    prefs.mac = it
                }
                found.name?.let { prefs.pcName = it }
                labelStatus.text = "Found ${found.name ?: found.host} at ${found.host}:${found.port}"
                FexClient.connect()
            }
        }.apply { isDaemon = true }.start()
    }

    private fun pair() {
        val code = fieldCode.text.toString().trim()
        if (code.length != 6) {
            labelStatus.text = "Enter the 6-digit code shown on the PC."
            return
        }
        prefs.host = fieldHost.text.toString().trim().ifBlank { null }
        prefs.mac = fieldMac.text.toString().trim().ifBlank { null }
        FexClient.connect()
        FexClient.pair(code) { ok, message ->
            runOnUiThread {
                labelStatus.text = message
                if (!ok) labelStatus.text = "$message Start the agent on the PC, then retry."
            }
        }
    }

    private fun speakTest() {
        prefs.speakReplies = true
        findViewById<CheckBox>(R.id.toggle_tts).isChecked = true
        tts.speak("feX is ready. This is the local voice.")
    }

    private fun requestAssistantRole() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val roleManager = getSystemService(RoleManager::class.java)
            if (roleManager != null && roleManager.isRoleAvailable(RoleManager.ROLE_ASSISTANT)) {
                if (roleManager.isRoleHeld(RoleManager.ROLE_ASSISTANT)) {
                    Toast.makeText(this, "feX is already your default assistant.", Toast.LENGTH_SHORT).show()
                    return
                }
                startActivityForResult(roleManager.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT), REQUEST_ROLE)
                return
            }
        }
        startActivity(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS))
        labelStatus.text = "Choose feX in the assistant settings."
    }

    private fun requestBatteryExemption() {
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))
        } else {
            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        }
        runCatching { startActivity(intent) }.onFailure {
            startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
    }

    private fun reportError() {
        val record = CrashLogger.buildReport("Manual report from the feX Android settings screen")
        val repo = prefs.githubRepo
        GitHubReporter.submit(repo, prefs.githubToken, record) { outcome ->
            if (outcome.submitted) {
                labelStatus.text = "Issue created: ${outcome.url}"
            } else {
                labelStatus.text = "${outcome.detail}. Opening a pre-filled issue page."
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(outcome.url))) }
            }
            CrashLogger.log("info", "github report: ${outcome.detail}", null)
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_ROLE) {
            labelStatus.text = if (resultCode == Activity.RESULT_OK) {
                "feX is now the default assistant. Long-press the assistant button to try it."
            } else {
                "The role request was cancelled."
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_MIC) {
            val granted = grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED
            labelStatus.text = if (granted) "Microphone allowed. Say “hey feX”." else "The wake word needs the microphone."
            if (granted) AgentService.start(this)
        }
    }

    companion object {
        private const val REQUEST_ROLE = 301
        private const val REQUEST_MIC = 302
    }
}
