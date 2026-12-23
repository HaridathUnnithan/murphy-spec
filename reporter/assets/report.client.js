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

  /**
   * Adds a class that starts CSS animations and takes it off again when they are over.
   * A hidden or paused page never runs them, so the timer makes sure that it still shows its final state.
   */
  const animateFor = (element, name, ms) => {
    if (calm || document.hidden) return;
    clearTimeout(animateFor.timers.get(element));
    element.classList.add(name);
    animateFor.timers.set(element, setTimeout(() => element.classList.remove(name), ms));
  };
  animateFor.timers = new Map();

  animateFor(root, 'intro', 3500);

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

  /** The new theme grows out of the button as a circle. */
  const spread = (transition, button) => {
    const box = button.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    transition.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 700, easing: 'cubic-bezier(0.65,0,0.35,1)', pseudoElement: '::view-transition-new(root)' }
      );
    }).catch(() => { /* skipped by a quick second click: the theme has changed anyway */ });
  };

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
        return;
      }
      spread(document.startViewTransition(change), button);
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
    const rows = all('.need, .problem-list > li, .lane, .lesson-list > li');
    const allElements = [...stats, ...causalSteps, ...rows];

    allElements.forEach(el => el.classList.add('reveal'));
    stats.forEach((el, index) => el.style.setProperty('--delay', `${index * 70}ms`));
    causalSteps.forEach((el) => {
      const index = [...el.parentElement.children].indexOf(el);
      el.style.setProperty('--delay', `${index * 120}ms`);
    });

    rows.forEach((el) => {
      const index = [...el.parentElement.children].indexOf(el);
      el.style.setProperty('--delay', `${Math.min(index, 8) * 60}ms`);
    });
    const show = (el) => el.classList.add('shown');
    observeOnce([...stats, ...causalSteps, ...rows], { threshold: 0.12, rootMargin: '0px 0px -8% 0px' }, show);

    window.addEventListener('beforeprint', () => {
      allElements.forEach(el => el.classList.add('shown'));
      all('details').forEach((d) => {
        d.hidden = false;
        d.open = true;
      });
    });
  };

  const countUp = () => {
    if (calm || !('IntersectionObserver' in window)) return;
    const elements = all('[data-count]');
    const runCount = (el) => {
      const target = Number.parseInt(el.textContent, 10);
      if (Number.isNaN(target)) return;
      let start = null;
      let over = false;
      const animate = (now) => {
        if (over) return;
        start ??= now;
        const progress = Math.min((now - start) / 900, 1);
        const ease = 1 - Math.pow(1 - progress, 3);
        el.textContent = progress < 1 ? Math.floor(ease * target) : target;
        if (progress < 1) requestAnimationFrame(animate);
      };
      requestAnimationFrame(animate);
      // A paused page must not be left with a half-counted number.
      setTimeout(() => {
        over = true;
        el.textContent = target;
      }, 1500);
    };

    observeOnce(elements.filter(el => /^\d+$/.test(el.textContent)), {}, runCount);
  };

  const EASE = 'cubic-bezier(0.22,1,0.36,1)';

  /** Moves the marker behind the chosen button. Only transforms, so it stays smooth. */
  const moveMarker = (marker, button) => {
    marker.style.width = `${button.offsetWidth}px`;
    marker.style.height = `${button.offsetHeight}px`;
    marker.style.transform = `translate(${button.offsetLeft}px, ${button.offsetTop}px)`;
  };

  const pickerButton = (detail) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pick';
    button.dataset.outcome = detail.dataset.outcome;
    ['.case-number', '.case-title', '.badge'].forEach((selector) => {
      const part = detail.querySelector(`summary ${selector}`);
      if (part) button.append(part.cloneNode(true));
    });
    return button;
  };

  const animateIn = (detail, direction) => {
    if (calm || document.hidden || !Element.prototype.animate) return;
    const parts = [detail.querySelector('summary'), detail.querySelector('.case-proof'), ...all('.case-part', detail)];
    const running = parts.map((part, index) => part.animate(
      [{ opacity: 0, transform: `translateY(${direction * 28}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 560, delay: Math.min(index, 7) * 45, easing: EASE, fill: 'backwards' }
    ));
    setTimeout(() => running.forEach(a => a.finish()), 1200);
  };

  /** With the script, one bug is shown at a time next to a list of all bugs. */
  const cases = () => {
    const deck = document.querySelector('[data-deck]');
    const details = all('details.case');
    if (!deck || details.length === 0) return;

    const picker = document.createElement('nav');
    picker.className = 'picker';
    picker.setAttribute('aria-label', 'Choose a bug');
    const marker = document.createElement('span');
    marker.className = 'marker';
    marker.setAttribute('aria-hidden', 'true');
    const buttons = details.map(pickerButton);
    picker.append(marker, ...buttons);
    deck.prepend(picker);
    deck.classList.add('is-deck');

    let chosen = -1;
    const choose = (index, moving = true) => {
      const direction = index < chosen ? -1 : 1;
      const changed = index !== chosen;
      chosen = index;
      details.forEach((d, i) => {
        d.hidden = i !== index;
        d.open = i === index;
      });
      buttons.forEach((b, i) => {
        if (i === index) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      });
      moveMarker(marker, buttons[index]);
      if (!changed || !moving) return;
      const button = buttons[index];
      const middle = button.offsetLeft - (picker.clientWidth - button.offsetWidth) / 2;
      picker.scrollTo({ left: middle, behavior: calm ? 'auto' : 'smooth' });
      animateFor(deck, 'drawing', 2600);
      animateIn(details[index], direction);
    };

    buttons.forEach((b, i) => b.addEventListener('click', () => choose(i)));
    picker.addEventListener('keydown', (e) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = (chosen + step + buttons.length) % buttons.length;
      choose(next);
      buttons[next].focus();
    });
    details.forEach((d) => {
      const summary = d.querySelector('summary');
      summary.tabIndex = -1;
      summary.addEventListener('click', e => e.preventDefault());
    });

    const explained = details.findIndex(d => d.querySelector('.causal'));
    choose(Math.max(0, explained), false);
    const settle = () => moveMarker(marker, buttons[chosen]);
    window.addEventListener('resize', settle);
    document.fonts?.ready.then(settle).catch(() => { /* the marker then keeps its first place */ });
    window.addEventListener('afterprint', () => choose(chosen, false));

    const openFromHash = () => {
      const index = details.findIndex(d => `#${d.id}` === location.hash);
      if (index < 0) return;
      choose(index);
      deck.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    };
    window.addEventListener('hashchange', openFromHash);
    // A second click on the same link does not change the address, but should still work.
    document.addEventListener('click', (e) => {
      const target = e.target.closest('a[href^="#case-"]');
      if (target && target.hash === location.hash) openFromHash();
    });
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
      root.classList.toggle('is-speaking', index >= 0);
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
        root.classList.add('is-speaking');
        say('Playing.');
        return;
      }
      synth.cancel();
      state.index = 0;
      state.token += 1;
      state.playing = true;
      say('Playing.');
      if (fromOutside) document.getElementById('voice-briefing')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });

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
      if (!state.playing) return;
      synth.pause();
      state.paused = true;
      root.classList.remove('is-speaking');
      say('Paused.');
    }));
    document.querySelectorAll('[data-stop]').forEach(b => b.addEventListener('click', stop));
    window.addEventListener('pagehide', () => synth.cancel());
  };

  [theme, ripple, reveal, countUp, cases, voice].forEach(run);
})();