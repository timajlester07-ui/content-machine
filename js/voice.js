/*
 * Jarvis's voice. Speaking uses the browser's built-in speech (no keys, works offline), and
 * prefers a British male voice. Listening uses the browser's speech recognition where it exists
 * (Chrome, Edge, Safari); elsewhere the mic button stays hidden and you type instead.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const synth = window.speechSynthesis || null;
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const PREFERRED = ['Daniel', 'Google UK English Male', 'Arthur', 'Oliver', 'Microsoft Ryan', 'Microsoft George', 'Reed', 'Rishi', 'Aaron', 'Fred'];
  let enabled = CM.store.get('voice', true) !== false;
  let voice = null;
  let rec = null;
  const listeners = new Set();

  function pickVoice() {
    if (!synth) return;
    const all = synth.getVoices() || [];
    const en = all.filter((v) => /^en/i.test(v.lang || ''));
    const score = (v) => {
      const i = PREFERRED.findIndex((n) => v.name.includes(n));
      const quality = /premium|enhanced|natural|neural/i.test(v.name) ? 0 : 50;
      const gb = /en-GB/i.test(v.lang) ? 0 : 20;
      return (i < 0 ? 99 : i) + quality + gb;
    };
    voice = en.slice().sort((a, b) => score(a) - score(b))[0] || all[0] || null;
  }
  if (synth) {
    pickVoice();
    if (synth.addEventListener) synth.addEventListener('voiceschanged', pickVoice);
  }

  const emit = (state) => listeners.forEach((fn) => fn(state));

  CM.voice = {
    canSpeak: !!synth,
    canListen: !!Rec,
    get enabled() {
      return enabled;
    },
    setEnabled(v) {
      enabled = !!v;
      CM.store.set('voice', enabled);
      if (!enabled) this.stop();
      emit({ enabled });
    },
    onState(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Speak a line. Browsers only allow this after you've clicked or typed on the page once. */
    speak(text) {
      if (!enabled || !synth || !text) return;
      try {
        synth.cancel();
        const clean = String(text).replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim();
        // Long answers are split so Chrome doesn't cut them off mid-sentence.
        const parts = clean.match(/[^.!?]+[.!?]*/g) || [clean];
        parts.forEach((p, i) => {
          const u = new SpeechSynthesisUtterance(p.trim());
          if (voice) {
            u.voice = voice;
            u.lang = voice.lang;
          }
          u.rate = 1.02;
          u.pitch = 0.92;
          if (i === 0) u.onstart = () => emit({ speaking: true });
          if (i === parts.length - 1) u.onend = u.onerror = () => emit({ speaking: false });
          synth.speak(u);
        });
      } catch (e) {
        /* speech unavailable */
      }
    },
    stop() {
      try {
        if (synth) synth.cancel();
      } catch (e) {
        /* ignore */
      }
      emit({ speaking: false });
    },
    /** Stop listening and keep what was heard (for a long listen). */
    done() {
      try {
        if (rec) rec.stop();
      } catch (e) {
        /* ignore */
      }
    },
    /** Listen for one sentence, or with `long` until done() is called. Resolves with the transcript, or '' if nothing was heard. */
    listen(onPartial, long) {
      if (!Rec) return Promise.reject(new Error('Speech recognition is not available in this browser.'));
      this.stop();
      if (rec) {
        try {
          rec.abort();
        } catch (e) {
          /* ignore */
        }
      }
      return new Promise((resolve, reject) => {
        rec = new Rec();
        rec.lang = 'en-US';
        rec.interimResults = true;
        rec.continuous = !!long;
        rec.maxAlternatives = 1;
        let finalText = '';
        rec.onresult = (ev) => {
          let interim = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const r = ev.results[i];
            if (r.isFinal) finalText += r[0].transcript;
            else interim += r[0].transcript;
          }
          if (onPartial) onPartial((finalText + interim).trim());
        };
        rec.onerror = (ev) => {
          emit({ listening: false });
          if (ev.error === 'no-speech' || ev.error === 'aborted') resolve('');
          else reject(new Error(ev.error === 'not-allowed' ? 'Microphone access was blocked.' : 'Speech recognition failed: ' + ev.error));
        };
        rec.onend = () => {
          emit({ listening: false });
          resolve(finalText.trim());
        };
        emit({ listening: true });
        try {
          rec.start();
        } catch (e) {
          emit({ listening: false });
          reject(e);
        }
      });
    },
  };
})();
