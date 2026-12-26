/**
 * currency.js — вкладка «Конвертер валют» (₽ / $ / ₸) без внешних API.
 * Курсы хранятся в storage.local и задаются вручную:
 * курс = сколько ₽ стоит одна единица валюты. RUB — базовая валюта (1 ₽ = 1 ₽).
 */

import { parseAmount, formatNumber, debounce } from './utils.js';
import { DEFAULT_RATES } from './storage.js';

/** Символы валют. */
const SYMBOLS = Object.freeze({
  RUB: '₽',
  USD: '$',
  KZT: '₸',
});

/** Все поддерживаемые валюты. */
const CURRENCIES = ['RUB', 'USD', 'KZT'];

export class CurrencyView {
  /**
   * @param {object} deps
   * @param {HTMLElement} deps.root — корневая секция вкладки «Конвертер»
   * @param {import('./storage.js').DataStore} deps.store
   * @param {import('./notifications.js').ToastManager} deps.toast
   */
  constructor({ root, store, toast }) {
    this.root = root;
    this.store = store;
    this.toast = toast;
    this.rates = { ...DEFAULT_RATES };
    this.source = 'RUB';
    /** Промежуточные результаты последнего пересчета { RUB:number|null, USD, KZT } */
    this.computed = { RUB: null, USD: null, KZT: null };
    this.saveRates = debounce(() => this.persistRates(), 400);
  }

  /** Инициализация: загрузка курсов, обработчики, первое отображение. */
  async init() {
    this.cacheDom();
    this.bindEvents();
    this.rates = await this.store.getRates();
    this.renderRates();
    this.renderResults();
  }

  /** Кэширует ссылки на DOM. */
  cacheDom() {
    this.dom = {
      amount: this.root.querySelector('#currencyAmount'),
      source: this.root.querySelector('#currencySource'),
      outRUB: this.root.querySelector('#currencyOutRUB'),
      outUSD: this.root.querySelector('#currencyOutUSD'),
      outKZT: this.root.querySelector('#currencyOutKZT'),
      rows: [...this.root.querySelectorAll('.currency-results__item')],
      rateUSD: this.root.querySelector('#rateUSD'),
      rateKZT: this.root.querySelector('#rateKZT'),
      rateRUB: this.root.querySelector('#rateRUB'),
      resetRates: this.root.querySelector('#resetRatesBtn'),
    };
  }

  /** Регистрирует обработчики. */
  bindEvents() {
    this.dom.amount.addEventListener('input', () => this.renderResults());

    this.dom.source.addEventListener('click', (event) => {
      const button = event.target.closest('[data-currency]');
      if (!button) {
        return;
      }
      this.source = button.dataset.currency in SYMBOLS ? button.dataset.currency : 'RUB';
      this.renderSourceButtons();
      this.renderResults();
    });

    // Клик по строке результата — копирование значения
    this.dom.rows.forEach((row) => {
      row.addEventListener('click', () => this.copyRow(row));
    });

    this.dom.rateUSD.addEventListener('input', () => this.applyRateChange('USD', this.dom.rateUSD));
    this.dom.rateKZT.addEventListener('input', () => this.applyRateChange('KZT', this.dom.rateKZT));
    this.dom.rateUSD.addEventListener('change', () => this.commitRate('USD', this.dom.rateUSD));
    this.dom.rateKZT.addEventListener('change', () => this.commitRate('KZT', this.dom.rateKZT));

    this.dom.resetRates.addEventListener('click', async () => {
      this.rates = await this.store.setRates(DEFAULT_RATES);
      this.renderRates();
      this.renderResults();
      this.toast.info('Курсы сброшены к значениям по умолчанию');
    });
  }

  /**
   * Живой пересчет при наборе курса: сохраняется только корректное значение.
   * @param {'USD'|'KZT'} currency
   * @param {HTMLInputElement} input
   */
  applyRateChange(currency, input) {
    const value = parseAmount(input.value);
    if (Number.isFinite(value) && value > 0) {
      this.rates[currency] = value;
      this.saveRates();
      this.renderResults();
      input.classList.remove('is-invalid');
    } else if (input.value.trim() !== '') {
      input.classList.add('is-invalid');
    } else {
      input.classList.remove('is-invalid');
    }
  }

  /**
   * Фиксация курса при уходе с поля: валидация, сохранение, подсказка пользователю.
   * @param {'USD'|'KZT'} currency
   * @param {HTMLInputElement} input
   */
  async commitRate(currency, input) {
    const value = parseAmount(input.value);
    if (!Number.isFinite(value) || value <= 0) {
      this.toast.error(`Некорректный курс ${SYMBOLS[currency]}: введите положительное число.`);
      input.classList.add('is-invalid');
      input.value = String(this.rates[currency]).replace('.', ',');
      return;
    }
    this.rates = await this.store.setRates({ ...this.rates, [currency]: value });
    this.renderRates();
    this.renderResults();
    this.toast.success(`Курс сохранен: 1 ${SYMBOLS[currency]} = ${formatNumber(value, 2)} ₽`);
  }

  /** Отложенное автосохранение курсов (при вводе). */
  async persistRates() {
    try {
      const saved = await this.store.setRates(this.rates);
      this.rates = saved;
    } catch (error) {
      console.error('currency.js: не удалось сохранить курсы', error);
    }
  }

  /** Отображает актуальные курсы в полях редактора. */
  renderRates() {
    this.dom.rateRUB.value = '1';
    this.dom.rateUSD.value = String(this.rates.USD).replace('.', ',');
    this.dom.rateKZT.value = String(this.rates.KZT).replace('.', ',');
    for (const input of [this.dom.rateUSD, this.dom.rateKZT]) {
      input.classList.remove('is-invalid');
    }
  }

  /** Подсвечивает выбранную исходную валюту. */
  renderSourceButtons() {
    this.dom.source.querySelectorAll('[data-currency]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.currency === this.source);
      button.setAttribute('aria-pressed', String(button.dataset.currency === this.source));
    });
  }

  /**
   * Пересчитывает суммы: amount в валюте source → все валюты.
   * Отображение обновляется сразу, без кнопок.
   */
  renderResults() {
    const amount = parseAmount(this.dom.amount.value);
    const hasAmount = Number.isFinite(amount) && amount > 0;
    const rub = hasAmount ? amount * this.rates[this.source] : null;

    for (const currency of CURRENCIES) {
      const output = this.dom[`out${currency}`];
      const converted = rub === null ? null : currency === this.source ? amount : rub / this.rates[currency];
      this.computed[currency] = converted;
      output.textContent = converted === null
        ? '—'
        : `${formatNumber(converted, 2)} ${SYMBOLS[currency]}`;
    }

    // Подсветка исходной валюты в результатах
    this.dom.rows.forEach((row) => {
      row.classList.toggle('is-source', row.dataset.currency === this.source);
    });
    this.renderSourceButtons();
  }

  /**
   * Копирует значение строки результата «сумма + символ».
   * @param {HTMLElement} row
   */
  async copyRow(row) {
    const currency = row.dataset.currency;
    const value = this.computed[currency];
    if (!Number.isFinite(value)) {
      this.toast.warning('В строке нет значения для копирования');
      return;
    }
    const text = `${value.toString().replace('.', ',')} ${SYMBOLS[currency]}`;
    const ok = await (async () => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    })();
    this.toast[ok ? 'success' : 'error'](ok ? `Скопировано: ${text}` : 'Не удалось скопировать значение');
  }
}
