/**
 * Small local command parser for typed or spoken text.
 * feX runs on the LAN without a cloud model, so intent matching stays local,
 * deterministic and fast. It also keeps the phone chat useful when offline.
 */

const RULES = [
  { test: /\b(help|what can you do|commands)\b/i, reply: 'help' },
  { test: /\b(hello|hi|hey|good morning|good evening)\b/i, reply: 'greeting' },
  { test: /\b(power off|turn off|shut ?down)\b/i, action: 'system.shutdown', say: 'Shutting down the PC.' },
  { test: /\b(reboot|restart)\b/i, action: 'system.restart', say: 'Restarting the PC.' },
  { test: /\b(sleep|suspend|stand ?by)\b/i, action: 'system.sleep', say: 'Putting the PC to sleep.' },
  { test: /\b(lock|lock screen|lock the pc)\b/i, action: 'system.lock', say: 'Locking the session.' },
  { test: /\b(play|pause|play pause|resume)\b/i, action: 'media.playpause', say: 'Media key sent.' },
  { test: /\b(volume|sound)\D{0,12}(\d{1,3})\b/i, action: 'system.volume', group: 2, say: 'Volume set.' },
  { test: /\b(status|uptime|how long)\b/i, action: 'power.status', say: 'Here is the status.' },
  { test: /\b(process|processes|task manager)\b/i, action: 'process.list', say: 'Here are the top processes.' },
  { test: /\b(open|launch|start)\s+(https?:\/\/\S+)/i, action: 'url.open', group: 2, key: 'url', say: 'Opening the page.' },
  { test: /\b(open|launch|start)\s+(.+)/i, action: 'app.launch', group: 2, key: 'target', say: 'Opening it.' },
];

const HELP_TEXT = [
  'I run on your local network. Try:',
  '• "lock the pc"',
  '• "open notepad"',
  '• "volume 30"',
  '• "power status"',
  '• "sleep" or "shut down"',
  '• "play pause"',
];

const GREETING = (hour = new Date().getHours()) => {
  if (hour < 12) return 'Good morning. What should I do?';
  if (hour < 18) return 'Hello. What should I do?';
  return 'Good evening. What should I do?';
};

/**
 * Match text against the built-in intents.
 * Returns { kind: 'task', action, args, say } or { kind: 'reply', text }.
 */
export function parseCommand(input) {
  const text = String(input ?? '').trim();
  if (!text) return { kind: 'reply', text: 'Say something and I will act on it.' };

  for (const rule of RULES) {
    const match = rule.test.exec(text);
    if (!match) continue;
    if (rule.reply === 'help') return { kind: 'reply', text: HELP_TEXT.join('\n') };
    if (rule.reply === 'greeting') return { kind: 'reply', text: GREETING() };

    const args = {};
    if (rule.action === 'system.volume') {
      args.level = Math.max(0, Math.min(100, Number(match[rule.group] ?? 30)));
    } else if (rule.action === 'app.launch') {
      args.target = match[rule.group].trim();
    } else if (rule.action === 'url.open') {
      args.url = match[rule.group].trim();
    }
    return { kind: 'task', action: rule.action, args, say: rule.say };
  }

  return {
    kind: 'reply',
    text: `I did not catch a command in "${text}". Say "help" to see what I can do.`,
  };
}

/** Turn a task result into the sentence feX speaks back. */
export function describeResult(result) {
  if (!result) return 'That did not work.';
  if (result.ok) {
    if (result.action === 'power.status' && result.output) {
      const uptime = Number(result.output.uptimeSec ?? 0);
      const hours = Math.floor(uptime / 3600);
      return `The PC is on. Uptime is ${hours} hour${hours === 1 ? '' : 's'}.`;
    }
    return 'Done.';
  }
  return `That failed: ${result.error ?? 'unknown error'}.`;
}
