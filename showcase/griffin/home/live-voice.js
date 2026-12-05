const tauri = window.__TAURI__;
let voiceCommands = Promise.resolve();
function command(id, listen, pause = false) {
  const result = voiceCommands.then(() =>
    tauri?.core.invoke('griffin_voice', { id, listen, pause }) ?? Promise.reject('unavailable'));
  voiceCommands = result.catch(() => {});
  return result;
}
let nextId = 0;

const voiceErrors = {
  setup_required: 'Enable voice under Settings → Listening.',
  setup_open: 'Finish voice setup in the Welcome window.',
  model_missing: 'Voice isn’t set up.',
  permission: 'Microphone access is blocked.',
  recognition: 'Speech recognition failed.',
  busy: 'The microphone is already in use.',
  unavailable: 'Voice is unavailable in this build.',
};

export function localVoice() {
  const voices = window.speechSynthesis?.getVoices().filter((voice) => voice.localService) ?? [];
  return voices.find((voice) => voice.lang.startsWith('en')) ?? voices[0];
}

export class LiveVoiceSession {
  id = null;
  view = 'closed';
  phase = 'idle';
  caption = '';
  level = 0;

  constructor({ render, submit, conversation, dictate, notify }) {
    Object.assign(this, { render, submit, conversation, dictate, notify });
    window.addEventListener('griffin-voice', ({ detail }) => this.receive(detail));
    // Prompt WebView2 to populate its local voice list ahead of the first reply.
    window.speechSynthesis?.getVoices();
  }

  open() {
    if (this.id == null) {
      this.stopDictation();
      if (window.speechSynthesis?.speaking) speechSynthesis.cancel();
      this.id = ++nextId;
      this.chatId = this.conversation().id;
      this.view = 'full';
      this.resume();
    } else {
      this.expand();
    }
  }

  expand() { this.view = 'full'; this.render(); }
  minimize() {
    if (this.view === 'full') { this.view = 'dock'; this.render(); }
  }

  async listen(id) {
    try {
      if (this.id === id || this.dictationId === id) await command(id, true);
    } catch (error) {
      this.receive({ workspaceTake: id, type: 'error', code: String(error) });
    }
  }

  update(phase, note = '') {
    this.phase = phase;
    this.note = note;
    this.render();
  }

  release(id) { command(id, false).catch(() => {}); }

  resume() {
    if (this.id == null) return;
    const { pending, awaiting } = this.conversation();
    if (pending) { this.update('thinking'); return; }
    if (awaiting) { this.update('paused', 'Retry the unanswered message to continue.'); return; }
    this.update('starting');
    this.listen(this.id);
  }

  beginTurn() {
    if (this.id == null) return null;
    command(this.id, false, true).catch(() => {});
    if (this.utterance) {
      this.utterance = null;
      speechSynthesis.cancel();
    }
    this.caption = '';
    this.level = 0;
    this.update('thinking');
    return this.id;
  }

  reply(id, message) {
    if (this.id == null || this.id !== id) return;
    const voice = localVoice();
    if (!voice) {
      this.notify('No local voice is installed. Griffin’s reply is in the chat.');
      this.resume();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(message.text);
    this.utterance = utterance;
    utterance.voice = voice;
    const current = () => this.utterance === utterance;
    utterance.onstart = () => {
      if (!current()) return;
      this.caption = message.text.trim().split(/\s+/u)[0];
      this.update('replying');
    };
    utterance.onboundary = ({ charIndex, charLength }) => {
      if (!current()) return;
      const rest = message.text.slice(charIndex);
      const wordEnd = charIndex + (charLength || rest.match(/^\S+/u)?.[0].length || 0);
      // Keep a readable window of recent words as the native engine reports their boundaries.
      this.caption = message.text.slice(0, wordEnd).trim().split(/\s+/u).slice(-14).join(' ');
      this.render();
    };
    const finish = (error) => {
      if (!current()) return;
      this.utterance = null;
      this.caption = '';
      if (error) this.notify('Local speech playback failed.');
      this.resume();
    };
    utterance.onend = () => finish(false);
    utterance.onerror = () => finish(true);
    speechSynthesis.speak(utterance);
  }

  end() {
    const id = this.id;
    if (id == null) return;
    this.id = null;
    this.stopDictation();
    this.chatId = null;
    this.view = 'closed';
    this.caption = '';
    this.level = 0;
    this.release(id);
    if (this.utterance) {
      this.utterance = null;
      speechSynthesis.cancel();
    }
    this.update('idle');
  }

  toggleDictation() {
    if (this.dictationId != null) { this.stopDictation(); return; }
    if (this.id != null) {
      if (this.utterance || this.phase === 'thinking') return;
      this.release(this.id);
      this.update('dictating');
    }
    this.dictationId = ++nextId;
    this.render();
    this.listen(this.dictationId);
  }

  stopDictation() {
    if (this.dictationId == null) return;
    const id = this.dictationId;
    this.dictationId = null;
    this.release(id);
    if (this.phase === 'dictating') this.resume();
    else this.render();
  }

  receive(event) {
    if (this.dictationId != null && (event.workspaceTake === this.dictationId || event.type === 'unavailable')) {
      if (event.type === 'final') this.dictate(event.text);
      if (event.type === 'error' || event.type === 'unavailable') {
        this.notify(voiceErrors[event.code ?? 'unavailable'] ?? 'Dictation could not hear you.');
        this.stopDictation();
      }
      if (event.type === 'final' || event.state === 'idle') this.stopDictation();
      return;
    }
    if (this.id == null || (event.workspaceTake !== this.id && event.type !== 'unavailable')) return;
    if (!['starting', 'waiting', 'hearing', 'transcribing'].includes(this.phase)) return;
    if ((event.type === 'error' && event.code !== 'nothing_heard') || event.type === 'unavailable') {
      this.release(this.id);
      this.update('unavailable', voiceErrors[event.code ?? 'unavailable'] ?? 'Couldn’t open the microphone.');
    } else if (event.type === 'final' && event.text.trim()) {
      this.submit(event.text);
    } else if (event.state === 'idle') {
      this.resume();
    } else if (event.state === 'listening') {
      this.update('waiting');
    } else if (event.state === 'processing') {
      this.update('transcribing');
    } else if (event.type === 'level' && ['waiting', 'hearing'].includes(this.phase)) {
      this.level = event.v;
      this.update(event.speech ? 'hearing' : 'waiting');
    }
  }
}
