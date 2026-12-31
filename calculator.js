/**
 * calculator.js — вкладка «Расчет стоимости»:
 * калькулятор комиссий площадки с мгновенным пересчетом.
 *
 * Формула:
 *   1) от суммы отнимается комиссия площадки (10% или 20%);
 *   2) от результата отнимается комиссия вывода по СБП (4%);
 *   3) отнимается фиксированная комиссия по таблице (зависит от исходной суммы);
 *   4) отнимается сумма, которую пользователь вписал в поле вычета (если вписал).
 */

import { parseAmount, formatMoney, round2, debounce } from './utils.js';

/**
 * Стоимость премиум-публикации (не поднятия). Диапазоны проверяются по ИСХОДНОЙ сумме.
 * [отСуммы включительно, доСуммы исключительно, комиссия в ₽].
 * Дробные цены до следующей границы относятся к предыдущей ступени.
 * Источник: https://playerok.com/terms-of-sale (проверено 26.12.2026).
 */
const FEE_TABLES = Object.freeze({
  10: Object.freeze([
    Object.freeze([90, 200, 9]),
    Object.freeze([200, 500, 15]),
    Object.freeze([500, 1000, 19]),
    Object.freeze([1000, 2500, 25]),
    Object.freeze([2500, 5000, 37]),
    Object.freeze([5000, 10000, 49]),
    Object.freeze([10000, Number.POSITIVE_INFINITY, 99]),
  ]),
  20: Object.freeze([
    Object.freeze([90, 200, 15]),
    Object.freeze([200, 500, 25]),
    Object.freeze([500, 1000, 37]),
    Object.freeze([1000, 2500, 49]),
    Object.freeze([2500, 5000, 75]),
    Object.freeze([5000, 10000, 99]),
    Object.freeze([10000, Number.POSITIVE_INFINITY, 149]),
  ]),
});

const SBP_WITHDRAWAL_RATE = 0.04;

/** Минимальная сумма, с которой действует таблица комиссий. */
const MIN_TABLE_AMOUNT = 90;

/**
 * Возвращает фиксированную комиссию для суммы и процента.
 * Суммы ниже минимальной используют самую низкую ступень (панель показывает подсказку).
 * @param {number} amount — исходная сумма
 * @param {number} percent — 10 или 20
 * @returns {number}
 */
function fixedFeeFor(amount, percent) {
  const table = FEE_TABLES[percent] ?? FEE_TABLES[10];
  for (const [from, to, fee] of table) {
    if (amount >= from && amount < to) {
      return fee;
    }
  }
  return table[0][2];
}

/**
 * Выполняет полный расчет по формуле панели.
 * @param {number} amount — исходная сумма (может быть 0/NaN → расчет не выполняется)
 * @param {number} percent — комиссия площадки
 * @param {number} extraDeduct — сумма, которую пользователь вписал для вычета (≥ 0)
 */
function calculate(amount, percent, extraDeduct) {
  const hasAmount = Number.isFinite(amount) && amount > 0;
  if (!hasAmount) {
    return null;
  }
  const feePercent = amount * (percent / 100);
  const afterPercent = amount - feePercent;
  const feeWithdrawal = afterPercent * SBP_WITHDRAWAL_RATE;
  const afterWithdrawal = afterPercent - feeWithdrawal;
  const feeTable = fixedFeeFor(amount, percent);
  const subtotal = round2(afterWithdrawal - feeTable);
  const extra = round2(extraDeduct);
  const final = round2(subtotal - extra);
  return { amount, percent, feePercent, afterPercent, feeWithdrawal, afterWithdrawal, feeTable, subtotal, extraDeduct: extra, final };
}

export class CalculatorView {
  /**
   * @param {object} deps
   * @param {HTMLElement} deps.root — секция калькулятора
   * @param {import('./storage.js').DataStore} deps.store
   * @param {import('./notifications.js').ToastManager} deps.toast
   */
  constructor({ root, store, toast }) {
    this.root = root;
    this.store = store;
    this.toast = toast;
    this.persistState = debounce(() => this.persist(), 400);
  }

  /** Инициализация: восстановление состояния, обработчики, первый расчет. */
  async init() {
    this.cacheDom();
    this.bindEvents();
    await this.restoreState();
    this.recalculate();
  }

  /** Кэширует ссылки на DOM. */
  cacheDom() {
    this.dom = {
      amount: this.root.querySelector('#calcAmount'),
      feeRadios: [...this.root.querySelectorAll('input[name="feePercent"]')],
      extra: this.root.querySelector('#extraDeduct'),
      final: this.root.querySelector('#calcFinal'),
      roi: this.root.querySelector('#calcRoi'),
      finalBox: this.root.querySelector('#calcFinalBox'),
      hint: this.root.querySelector('#calcHint'),
      reset: this.root.querySelector('#calcReset'),
    };
  }

  /** Регистрирует обработчики мгновенного пересчета. */
  bindEvents() {
    this.dom.amount.addEventListener('input', () => {
      this.recalculate();
      this.persistState();
    });
    this.dom.amount.addEventListener('blur', () => this.normalizeAmountDisplay());

    for (const radio of this.dom.feeRadios) {
      radio.addEventListener('change', () => {
        this.recalculate();
        this.persistState();
      });
    }
    this.dom.extra.addEventListener('input', () => {
      this.recalculate();
      this.persistState();
    });
    this.dom.extra.addEventListener('blur', () => this.normalizeExtraDisplay());

    this.dom.reset.addEventListener('click', async () => {
      this.dom.amount.value = '';
      this.dom.extra.value = '';
      this.setFeePercent(10);
      this.recalculate();
      await this.persist();
      this.dom.amount.focus();
    });
  }

  /**
   * Восстанавливает сохраненное состояние калькулятора (если включено автосохранение).
   */
  async restoreState() {
    const settings = await this.store.getSettings();
    if (settings.autoSave) {
      const state = settings.calculator;
      this.dom.amount.value = state.amount;
      this.dom.amount.dispatchEvent(new Event('blur'));
      this.setFeePercent(state.feePercent);
      this.dom.extra.value = state.extraDeduct;
      this.dom.extra.dispatchEvent(new Event('blur'));
    } else {
      this.dom.amount.value = '';
      this.dom.extra.value = '';
      this.setFeePercent(10);
    }
  }

  /** Текущий выбранный процент комиссии. */
  getFeePercent() {
    const checked = this.dom.feeRadios.find((radio) => radio.checked);
    return checked ? Number(checked.value) : 10;
  }

  /**
   * Устанавливает комиссию программно.
   * @param {number} percent — 10 или 20
   */
  setFeePercent(percent) {
    const value = percent === 20 ? 20 : 10;
    for (const radio of this.dom.feeRadios) {
      radio.checked = Number(radio.value) === value;
    }
  }

  /** Приводит поле суммы к аккуратному виду при потере фокуса. */
  normalizeAmountDisplay() {
    const value = parseAmount(this.dom.amount.value);
    if (Number.isFinite(value) && value >= 0 && this.dom.amount.value.trim() !== '') {
      this.dom.amount.value = String(round2(value)).replace('.', ',');
    }
  }

  /** Приводит поле вычета к аккуратному виду при потере фокуса. */
  normalizeExtraDisplay() {
    const value = parseAmount(this.dom.extra.value);
    if (Number.isFinite(value) && value >= 0 && this.dom.extra.value.trim() !== '') {
      this.dom.extra.value = String(round2(value)).replace('.', ',');
    }
  }

  /**
   * Пересчитывает чистую прибыль и доходность закупки.
   * Все изменения выполняются сразу, без кнопки «Рассчитать».
   */
  recalculate() {
    const amount = parseAmount(this.dom.amount.value);
    const percent = this.getFeePercent();
    const extraRaw = parseAmount(this.dom.extra.value);
    const extraDeduct = Number.isFinite(extraRaw) && extraRaw > 0 ? extraRaw : 0;
    const result = calculate(amount, percent, extraDeduct);

    if (!result) {
      this.dom.final.textContent = '0,00 ₽';
      this.setRow(this.dom.roi, '—');
      this.dom.finalBox.classList.remove('is-negative');
      this.dom.hint.hidden = true;
      return;
    }

    this.dom.final.textContent = formatMoney(result.final);
    const hasPurchase = Number.isFinite(extraRaw) && result.extraDeduct > 0;
    const formatPercent = (value) => `${round2(value).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
    this.setRow(this.dom.roi, hasPurchase ? formatPercent(result.final * 100 / result.extraDeduct) : '—');
    this.dom.finalBox.classList.toggle('is-negative', result.final < 0);
    this.dom.hint.hidden = result.amount >= MIN_TABLE_AMOUNT;
  }

  /**
   * Записывает значение доходности.
   * @param {HTMLElement} row
   * @param {string} text
   */
  setRow(row, text) {
    row.textContent = text;
    row.classList.toggle('is-muted', text === '—');
  }

  /** Сохраняет состояние калькулятора, если включено автосохранение. */
  async persist() {
    try {
      const settings = await this.store.getSettings();
      if (!settings.autoSave) {
        return;
      }
      await this.store.patchSettings({
        calculator: {
          amount: this.dom.amount.value,
          feePercent: this.getFeePercent(),
          extraDeduct: this.dom.extra.value,
        },
      });
    } catch (error) {
      console.error('calculator.js: не удалось сохранить состояние', error);
    }
  }
}
