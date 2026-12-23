// Whoever knows a webhook address can post to the channel, so it counts as a secret.
const WEBHOOK = /https?:\/\/(?:[\w-]+\.)?(?:discord(?:app)?\.com\/api\/webhooks|hooks\.slack\.com)\/[^\s"'<>)]+/gi;

export function cleanText(value, max = 600) {
  if (value == null) return '';
  let str = String(value);
  // Control characters and direction marks (U+202A-202E, U+2066-2069).
  // U+200C and U+200D survive.
  str = str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '');
  str = str.replace(WEBHOOK, '[hidden]');
  str = str.replace(/\b(?:gh[oprsu]_|github_pat_|sq[apu]_|AIza|sk-)[\w-]{8,}/g, '[hidden]');
  str = str.replace(/[A-Za-z]:[\\/]Users[\\/][^\\/\s]+/gi, '~');
  str = str.replace(/(https?:\/\/)[^\s\/@]+@/g, '$1');
  str = str.trim();
  if (str.length > max) {
    const points = Array.from(str);
    if (points.length > max) {
      return points.slice(0, max - 1).join('') + '\u2026';
    }
  }
  return str;
}

export function cleanLink(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return '';
    if (url.username || url.password) return '';
    if (/[ \t\n\r"<>]/.test(value)) return '';
    return cleanText(value, Infinity) === value ? value : '';
  } catch {
    return '';
  }
}

class SafeString {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

function escape(s) {
  if (s instanceof SafeString) return s.value;
  if (s == null || s === false) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function html(strings, ...values) {
  let result = '';
  for (let i = 0; i < strings.length; i++) {
    result += strings[i];
    if (i < values.length) {
      const val = values[i];
    if (Array.isArray(val)) {
      result += val.filter(v => v !== null && v !== undefined && v !== false).map(escape).join('');
    } else if (val !== null && val !== undefined && val !== false) {
      result += escape(val);
    }
    }
  }
  return new SafeString(result);
}

export function raw(text) {
  return new SafeString(text);
}

const IST = 'Asia/Kolkata';

export function clock(ms) {
  if (ms == null) return 'unknown time';
  const date = new Date(ms);
  const formatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST,
    hour: 'numeric',
    minute: 'numeric',
    hour12: true
  });
  return formatter.format(date).replace(/\u202f/g, ' ').replace(/am/i, 'AM').replace(/pm/i, 'PM');
}

export function longDate(ms) {
  if (ms == null) return 'unknown date';
  const date = new Date(ms);
  const formatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  return formatter.format(date);
}

export function duration(ms) {
  if (ms == null || ms < 0) return 'unknown duration';
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours} hour${hours === 1 ? '' : 's'}${remainingMinutes > 0 ? ` ${remainingMinutes} minute${remainingMinutes === 1 ? '' : 's'}` : ''}`;
}

export function plural(count, one, many) {
  if (count === 1) return `1 ${one}`;
  return `${count} ${many || one + 's'}`;
}
