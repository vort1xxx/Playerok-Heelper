/**
 * utils.js — общие вспомогательные функции.
 * Все функции чистые (там, где это возможно) и не зависят от глобальных переменных.
 */

/**
 * Ограничивает число диапазоном [min, max].
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Генерирует уникальный идентификатор вида `prefix_<time>_<random>`.
 * @param {string} [prefix='id']
 * @returns {string}
 */
export function uid(prefix = 'id') {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

/** Таблица экранирования HTML-спецсимволов. */
const ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
});

/**
 * Экранирует строку для безопасной вставки в innerHTML.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]);
}

/**
 * Склоняет существительное по числу: pluralize(2, 'шаблон', 'шаблона', 'шаблонов') → «шаблона».
 * @param {number} count
 * @param {string} one — для 1
 * @param {string} few — для 2–4
 * @param {string} many — для прочих
 * @returns {string}
 */
export function pluralize(count, one, few, many) {
  const mod10 = Math.abs(count) % 10;
  const mod100 = Math.abs(count) % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return one;
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return few;
  }
  return many;
}

/**
 * Разбирает пользовательский ввод денежной суммы («1 000,50», «1000.5») в число.
 * @param {string|number} raw
 * @returns {number} NaN, если ввод не являлся числом
 */
export function parseAmount(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return NaN;
  }
  const normalized = String(raw)
    .replace(/[\s\u00a0]/g, '')
    .replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    return NaN;
  }
  return Number(normalized);
}

/**
 * Форматирует число по локали ru-RU.
 * @param {number} value
 * @param {number} [fractionDigits=2]
 * @returns {string}
 */
export function formatNumber(value, fractionDigits = 2) {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(safe);
}

/**
 * Форматирует сумму в рублях с двумя знаками после запятой.
 * @param {number} value
 * @returns {string}
 */
export function formatMoney(value) {
  return `${formatNumber(value, 2)} ₽`;
}

/**
 * Округляет значение до двух знаков после запятой (копеек).
 * @param {number} value
 * @returns {number}
 */
export function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Форматирует метку времени в человекочитаемую дату «24.10.2026, 14:05».
 * @param {number} timestamp
 * @returns {string}
 */
export function formatDate(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Возвращает «дата-имя» для файла экспорта: 2026-10-24.
 * @returns {string}
 */
export function dateStamp() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Откладывает вызов функции до прекращения событий на delay мс.
 * @template {Function} T
 * @param {T} fn
 * @param {number} [delay=250]
 * @returns {T & { flush(): void }}
 */
export function debounce(fn, delay = 250) {
  let timer = null;
  const wrapped = (...args) => {
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, delay);
  };
  /** Немедленный вызов отложенной функции (используется при импорте/сбросе). */
  wrapped.flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
      fn();
    }
  };
  return wrapped;
}

/**
 * Скачивает структуру данных как JSON-файл.
 * @param {unknown} data
 * @param {string} filename
 */
export function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Читает файл и разбирает его как JSON с понятными сообщениями об ошибках.
 * @param {File|null} file
 * @returns {Promise<unknown>}
 * @throws {Error} если файл не прочитался или это не JSON
 */
export async function readJsonFile(file) {
  if (!file) {
    throw new Error('Файл не выбран.');
  }
  let text;
  try {
    text = await file.text();
  } catch {
    throw new Error('Не удалось прочитать файл. Возможно, он занят другой программой.');
  }
  if (!text.trim()) {
    throw new Error('Файл пуст: импортировать нечего.');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Файл поврежден: содержимое не является корректным JSON.');
  }
}

/**
 * Копирует текст в буфер обмена с запасным вариантом через execCommand.
 * Требует разрешения clipboardWrite.
 * @param {string} text
 * @returns {Promise<boolean>} true, если копирование удалось
 */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', 'readonly');
      area.className = 'visually-hidden';
      document.body.append(area);
      area.select();
      area.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
