(function() {
  'use strict';
  const root = document.documentElement;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const all = (selector, from = document) => [...from.querySelectorAll(selector)];

  const run = (feature) => {
    try {
      feature();
    } catch (e) {
      console.warn(e.message);
    }
  };

  root.classList.add('js');

  const savedTheme = () => {
    try {
      const t = localStorage.getItem('murphy-theme');
      return (t === 'light' || t === 'dark') ? t : null;
    } catch (e) {
      /* private mode: the theme is not remembered */
      return null;
    }
  };

  const currentTheme = () => {
    const saved = savedTheme();
    if (saved) return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };

  const initialTheme = savedTheme();
  if (initialTheme) {
    root.dataset.theme = initialTheme;
  }

  const theme = () => {
    const button = document.querySelector('[data-theme-toggle]');
    if (!button) return;
    button.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
    button.addEventListener('click', () => {
      const current = root.dataset.theme || currentTheme();
      const next = current === 'dark' ? 'light' : 'dark';
      const change = () => {
        root.dataset.theme = next;
        button.setAttribute('aria-pressed', String(next === 'dark'));
        try {
          localStorage.setItem('murphy-theme', next);
        } catch (e) { /* private mode: the theme is not remembered */ }
      };
      if (calm || !document.startViewTransition) {
        change();
      } else {
        document.startViewTransition(change);
      }
    });
  };

  const ripple = () => {
    document.addEventListener('pointerdown', (e) => {
      if (calm) return;
      const target = e.target.closest('button');
      if (!target) return;
      const rect = target.getBoundingClientRect();
      const span = document.createElement('span');
      span.className = 'ripple';
      span.style.left = `${e.clientX - rect.left}px`;
      span.style.top = `${e.clientY - rect.top}px`;
      target.appendChild(span);
      span.addEventListener('animationend', () => span.remove());
    });
  };

  const observeOnce = (elements, options, callback) => {
    if (calm || !('IntersectionObserver' in window)) {
      elements.forEach(callback);
      return;
    }
    const observer = new IntersectionObserver((entries, obs) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          callback(entry.target);
          obs.unobserve(entry.target);
        }
      });
    }, options);
    elements.forEach(el => observer.observe(el));
  };

  const reveal = () => {
    const stats = all('.stat');
    const causalSteps = all('.causal-step');
    const sections = all('.card-section');
    const allElements = [...stats, ...causalSteps, ...sections];

    allElements.forEach(el => el.classList.add('reveal'));
    stats.forEach((el, index) => el.style.setProperty('--delay', `${index * 70}ms`));
    causalSteps.forEach((el) => {
      const index = [...el.parentElement.children].indexOf(el);
      el.style.setProperty('--delay', `${index * 120}ms`);
    });

    const show = (el) => el.classList.add('shown');
    // A long section never fits 12% of itself into the window, so sections get a lower threshold.
    observeOnce(sections, { threshold: 0.01 }, show);
    observeOnce([...stats, ...causalSteps], { threshold: 0.12, rootMargin: '0px 0px -8% 0px' }, show);

    window.addEventListener('beforeprint', () => {
      allElements.forEach(el => el.classList.add('shown'));
      all('details').forEach(d => d.open = true);
    });
  };

  const countUp = () => {
    if (calm || !('IntersectionObserver' in window)) return;
    const elements = all('[data-count]');
    const runCount = (el) => {
      const target = Number.parseInt(el.textContent, 10);
      if (Number.isNaN(target)) return;
      const start = performance.now();
      const animate = (now) => {
        const elapsed = now - start;
        const progress = Math.min(elapsed / 900, 1);
        const ease = 1 - Math.pow(1 - progress, 3);
        el.textContent = Math.floor(ease * target);
        if (progress < 1) requestAnimationFrame(animate);
        else el.textContent = target;
      };
      requestAnimationFrame(animate);
    };

    observeOnce(elements.filter(el => /^\d+$/.test(el.textContent)), {}, runCount);
  };

  const cases = () => {
    const details = all('details.case');
    let animating = false;

    details.forEach(d => {
      const summary = d.querySelector('summary');
      const body = d.querySelector('.case-body');
      if (!summary || !body) return;

      summary.addEventListener('click', (e) => {
        if (calm || !Element.prototype.animate) return;
        if (animating) {
          e.preventDefault();
          return;
        }
        if (d.open) {
          e.preventDefault();
          animating = true;
          const animation = body.animate([
            { opacity: 1, transform: 'none' },
            { opacity: 0, transform: 'translateY(-8px)' }
          ], { duration: 320, easing: 'cubic-bezier(0.22,1,0.36,1)' });
          animation.finished.finally(() => {
            d.open = false;
            animating = false;
          });
        }
      });
      d.addEventListener('toggle', () => {
        if (d.open && !animating && !calm && Element.prototype.animate) {
          animating = true;
          const animation = body.animate([
            { opacity: 0, transform: 'translateY(-8px)' },
            { opacity: 1, transform: 'none' }
          ], { duration: 320, easing: 'cubic-bezier(0.22,1,0.36,1)' });
          animation.finished.finally(() => animating = false);
        }
      });
    });

    const openFromHash = () => {
      const hash = location.hash;
      if (!/^#case-\d+$/.test(hash)) return;
      const el = document.getElementById(hash.substring(1));
      if (el) {
        el.open = true;
        el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
      }
    };
    window.addEventListener('hashchange', openFromHash);
    openFromHash();
  };

  const voice = () => {
    const synth = window.speechSynthesis;
    const spans = all('[data-say]');
    const status = document.querySelector('[data-voice-status]');
    const say = (text) => { if (status) status.textContent = text; };

    if (!synth || !window.SpeechSynthesisUtterance) {
      say('This browser cannot read aloud. The text is above.');
      all('[data-play], [data-pause], [data-stop]').forEach(b => b.disabled = true);
      return;
    }

    let state = { index: 0, playing: false, paused: false, token: 0, utterance: null };

    const pickVoice = () => {
      const voices = synth.getVoices();
      const enVoices = voices.filter(v => v.lang.replace('_', '-').startsWith('en'));
      return enVoices.find(v => v.lang.replace('_', '-') === 'en-IN') || enVoices[0] || voices[0];
    };

    const highlight = (index) => {
      spans.forEach((s, i) => s.classList.toggle('speaking', i === index));
    };

    const stop = () => {
      state.token += 1;
      state.playing = false;
      state.paused = false;
      synth.cancel();
      highlight(-1);
      say('Stopped.');
    };

    const speakNext = (token) => {
      if (token !== state.token) return;
      if (state.index >= spans.length) {
        state.playing = false;
        say('Finished.');
        highlight(-1);
        return;
      }
      const span = spans[state.index];
      const utterance = new SpeechSynthesisUtterance(span.textContent.trim());
      const voice = pickVoice();
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = 'en-IN';
      }
      utterance.rate = 1;
      utterance.onend = () => {
        if (token === state.token) {
          state.index += 1;
          speakNext(token);
        }
      };
      utterance.onerror = (e) => {
        if (token === state.token && e.error !== 'interrupted' && e.error !== 'canceled') {
          stop();
          say('The voice stopped. The text is above.');
        }
      };
      state.utterance = utterance;
      highlight(state.index);
      synth.speak(utterance);
    };

    const play = (fromOutside) => {
      if (state.playing && !state.paused) return;
      if (state.paused) {
        synth.resume();
        state.paused = false;
        say('Playing.');
        return;
      }
      synth.cancel();
      state.index = 0;
      state.token += 1;
      state.playing = true;
      say('Playing.');
      if (fromOutside) document.getElementById('voice-briefing')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });

      if (synth.getVoices().length === 0) {
        const token = state.token;
        let started = false;
        const timeout = setTimeout(() => {
          synth.removeEventListener('voiceschanged', onVoices);
          if (!started && token === state.token) {
            stop();
            say('No voice is installed on this device. The text is above.');
          }
        }, 1500);
        const onVoices = () => {
          if (started) return;
          started = true;
          clearTimeout(timeout);
          speakNext(token);
          synth.removeEventListener('voiceschanged', onVoices);
        };
        synth.addEventListener('voiceschanged', onVoices);
      } else {
        speakNext(state.token);
      }
    };

    document.querySelectorAll('[data-play]').forEach(b => b.addEventListener('click', () => play(!b.closest('#voice-briefing'))));
    document.querySelectorAll('[data-pause]').forEach(b => b.addEventListener('click', () => {
      if (state.playing) { synth.pause(); state.paused = true; say('Paused.'); }
    }));
    document.querySelectorAll('[data-stop]').forEach(b => b.addEventListener('click', stop));
    window.addEventListener('pagehide', () => synth.cancel());
  };

  [theme, ripple, reveal, countUp, cases, voice].forEach(run);
})();