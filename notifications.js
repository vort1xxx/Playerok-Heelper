/**
 * notifications.js — менеджер всплывающих toast-уведомлений.
 * Уведомления показываются внутри панели и не мешают работе браузера.
 * DOM строится через createElement — без innerHTML (безопасно для ревью AMO).
 */

/** SVG-фигуры иконок для типов уведомлений: path с d= или круг с cx/cy/r. */
const TYPE_SHAPES = Object.freeze({
  success: Object.freeze([{ d: 'M5 12.5 10 17.5 19 7' }]),
  error: Object.freeze([{ d: 'M6 6l12 12M18 6 6 18' }]),
  warning: Object.freeze([{ d: 'M12 4.5 21 20H3z' }, { d: 'M12 10v4.5M12 17.2v.1' }]),
  info: Object.freeze([{ cx: 12, cy: 12, r: 9 }, { d: 'M12 11v6M12 7.8v.1' }]),
});

/** Фигуры иконки «закрыть» на кнопке уведомления. */
const CLOSE_SHAPES = Object.freeze([{ d: 'M6 6l12 12M18 6 6 18' }]);

/** Непрерываемый svg: http://www.w3.org/2000/svg */
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Разрешённые типы уведомлений. */
const TYPES = new Set(['success', 'error', 'warning', 'info']);

/**
 * Собирает SVG-иконку из списка фигур (DOM API).
 * @param {Array<{d?:string, cx?:number, cy?:number, r?:number}>} shapes
 * @returns {SVGElement}
 */
function buildSvg(shapes) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const shape of shapes) {
    const el = document.createElementNS(SVG_NS, shape.d === undefined ? 'circle' : 'path');
    for (const [name, value] of Object.entries(shape)) {
      el.setAttribute(name, String(value));
    }
    el.setAttribute('fill', 'none');
    el.setAttribute('stroke', 'currentColor');
    el.setAttribute('stroke-width', '2');
    el.setAttribute('stroke-linecap', 'round');
    el.setAttribute('stroke-linejoin', 'round');
    svg.append(el);
  }
  return svg;
}

export class ToastManager {
  /** Максимальное количество одновременно видимых уведомлений. */
  #maxVisible = 4;
  /** Базовая длительность показа, мс. */
  #defaultDuration = 2800;

  /**
   * @param {string} containerSelector — селектор контейнера уведомлений
   */
  constructor(containerSelector) {
    const container = document.querySelector(containerSelector);
    if (!container) {
      throw new Error(`ToastManager: контейнер ${containerSelector} не найден.`);
    }
    this.container = container;
  }

  /**
   * Показывает уведомление.
   * @param {string} message — текст уведомления
   * @param {('success'|'error'|'warning'|'info')} [type='success']
   * @param {{ duration?: number }} [options]
   * @returns {HTMLElement} созданный элемент уведомления
   */
  show(message, type = 'success', { duration = this.#defaultDuration } = {}) {
    const toastType = TYPES.has(type) ? type : 'success';
    const textMessage = String(message ?? '').trim() || 'Готово';

    // Если уведомлений слишком много — удаляем самые старые.
    while (this.container.children.length >= this.#maxVisible) {
      this.container.firstElementChild.remove();
    }

    // Элементы собираются через DOM API: вся динамическая информация —
    // через textContent/className, без innerHTML.
    const toast = document.createElement('div');
    toast.className = `toast toast--${toastType}`;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');

    const icon = document.createElement('span');
    icon.className = 'toast__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.append(buildSvg(TYPE_SHAPES[toastType] ?? TYPE_SHAPES.success));

    const text = document.createElement('span');
    text.className = 'toast__text';
    text.textContent = textMessage;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'toast__close';
    closeBtn.type = 'button';
    closeBtn.title = 'Закрыть';
    closeBtn.setAttribute('aria-label', 'Закрыть уведомление');
    closeBtn.append(buildSvg(CLOSE_SHAPES));

    toast.append(icon, text, closeBtn);

    const dismiss = () => removeToast(toast);
    closeBtn.addEventListener('click', dismiss);

    this.container.append(toast);
    // Анимация появления: класс добавляется после кадра отрисовки.
    requestAnimationFrame(() => toast.classList.add('toast--visible'));

    let timer = null;
    if (duration > 0) {
      timer = setTimeout(dismiss, Math.max(500, duration));
    }
    return toast;

    /** Плавно скрывает и удаляет элемент. */
    function removeToast(element) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (!element.isConnected) {
        return;
      }
      element.classList.remove('toast--visible');
      setTimeout(() => element.remove(), 400);
    }
  }

  /** Успешное действие. */
  success(message, options) {
    return this.show(message, 'success', options);
  }

  /** Ошибка. */
  error(message, options) {
    return this.show(message, 'error', options);
  }

  /** Предупреждение. */
  warning(message, options) {
    return this.show(message, 'warning', options);
  }

  /** Нейтральная информация. */
  info(message, options) {
    return this.show(message, 'info', options);
  }
}
