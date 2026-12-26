/**
 * storage.js — единый слой доступа к storage.local.
 * Здесь хранятся шаблоны, настройки, курсы валют, резервные копии и команды для панели.
 */

import { clamp, uid } from './utils.js';

/** Ключи, используемые в storage.local. */
export const STORAGE_KEYS = Object.freeze({
  templates: 'templates',
  settings: 'settings',
  rates: 'rates',
  products: 'products',
  backup: 'backup',
  uiCommand: 'uiCommand',
});

/** Настройки по умолчанию. */
export const DEFAULT_SETTINGS = Object.freeze({
  fontSize: 100,        // % от базового размера шрифта (60–150)
  panelScale: 100,      // % масштаба интерфейса панели (70–140)
  animationSpeed: 100,  // % скорости анимаций (0 — анимации отключены)
  autoSave: true,       // автосохранение состояния калькулятора
  sortBy: 'updatedAt',  // поле сортировки шаблонов
  sortDir: 'desc',      // направление сортировки
  lastTab: 'calculator', // последняя открытая вкладка
  menuSide: 'left',     // сторона вертикального меню панели: 'left' | 'right'
  lastTemplateId: null, // id последнего использованного скопированного шаблона
  calculator: Object.freeze({
    amount: '',
    feePercent: 10,
    extraDeduct: '',
  }),
});

/** Курсы по умолчанию: сколько ₽ стоит одна единица валюты. */
export const DEFAULT_RATES = Object.freeze({
  RUB: 1,
  USD: 95,
  KZT: 0.19,
});

/** Допустимые значения полей настроек. */
const SORT_FIELDS = new Set(['name', 'category', 'createdAt', 'updatedAt']);
const SORT_DIRS = new Set(['asc', 'desc']);
const TABS = new Set(['calculator', 'currency', 'settings']);
const MENU_SIDES = new Set(['left', 'right']);
const FEE_CHOICES = new Set([10, 20]);

/**
 * Приводит произвольный объект к корректному шаблону.
 * Поврежденные/отсутствующие поля заменяются безопасными значениями.
 * @param {unknown} raw
 * @param {{ newId?: boolean }} [options] — принудительно сгенерировать новый id (нужно при импорте)
 * @returns {object}
 */
export function normalizeTemplate(raw, { newId = false } = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const now = Date.now();
  const createdAt = Number.isFinite(Number(source.createdAt)) && Number(source.createdAt) > 0
    ? Number(source.createdAt)
    : now;
  const updatedAtRaw = Number(source.updatedAt);
  return {
    id: newId || typeof source.id !== 'string' || !source.id.trim() ? uid('tpl') : source.id,
    name: typeof source.name === 'string' && source.name.trim().length > 0
      ? source.name.slice(0, 200)
      : 'Без названия',
    category: typeof source.category === 'string' ? source.category.trim().slice(0, 80) : '',
    text: typeof source.text === 'string' ? source.text.slice(0, 20000) : '',
    createdAt,
    updatedAt: Number.isFinite(updatedAtRaw) && updatedAtRaw >= createdAt ? updatedAtRaw : createdAt,
  };
}

/**
 * Проверяет и приводит настройки к безопасному виду (защита от поврежденного JSON).
 * @param {unknown} raw
 * @returns {object} копия настроек
 */
export function sanitizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const calcSource = source.calculator && typeof source.calculator === 'object' ? source.calculator : {};
  const feePercent = FEE_CHOICES.has(Number(calcSource.feePercent)) ? Number(calcSource.feePercent) : 10;
  const amount = typeof calcSource.amount === 'string' ? calcSource.amount.slice(0, 32) : '';
  const extraDeduct = typeof calcSource.extraDeduct === 'string' ? calcSource.extraDeduct.slice(0, 32) : '';
  const calc = Object.freeze({
    amount,
    feePercent,
    extraDeduct,
  });
  return {
    fontSize: clamp(Number(source.fontSize) || DEFAULT_SETTINGS.fontSize, 60, 150),
    panelScale: clamp(Number(source.panelScale) || DEFAULT_SETTINGS.panelScale, 70, 140),
    animationSpeed: Number.isFinite(Number(source.animationSpeed)) && Number(source.animationSpeed) >= 0
      ? clamp(Number(source.animationSpeed), 0, 200)
      : DEFAULT_SETTINGS.animationSpeed,
    autoSave: typeof source.autoSave === 'boolean' ? source.autoSave : DEFAULT_SETTINGS.autoSave,
    sortBy: SORT_FIELDS.has(source.sortBy) ? source.sortBy : DEFAULT_SETTINGS.sortBy,
    sortDir: SORT_DIRS.has(source.sortDir) ? source.sortDir : DEFAULT_SETTINGS.sortDir,
    lastTab: TABS.has(source.lastTab) ? source.lastTab : DEFAULT_SETTINGS.lastTab,
    menuSide: MENU_SIDES.has(source.menuSide) ? source.menuSide : DEFAULT_SETTINGS.menuSide,
    lastTemplateId: typeof source.lastTemplateId === 'string' ? source.lastTemplateId : null,
    calculator: calc,
  };
}

/**
 * Проверяет и приводит курсы валют: все курсы — положительные конечные числа.
 * @param {unknown} raw
 * @returns {object}
 */
export function sanitizeRates(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const read = (value, fallback) => {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : fallback;
  };
  return {
    RUB: read(source.RUB, DEFAULT_RATES.RUB),
    USD: read(source.USD, DEFAULT_RATES.USD),
    KZT: read(source.KZT, DEFAULT_RATES.KZT),
  };
}

export class DataStore {
  /**
   * Читает «сырое» значение ключа без валидации.
   * @param {string} key
   * @returns {Promise<unknown>}
   */
  async readRaw(key) {
    const result = await browser.storage.local.get(key);
    return result[key];
  }

  /**
   * Записывает «сырое» значение ключа.
   * @param {string} key
   * @param {unknown} value
   */
  async writeRaw(key, value) {
    await browser.storage.local.set({ [key]: value });
  }

  /** Создает недостающие ключи с дефолтными значениями (при первом запуске). */
  async ensureDefaults() {
    const snapshot = await browser.storage.local.get([
      STORAGE_KEYS.settings,
      STORAGE_KEYS.rates,
    ]);
    if (!snapshot[STORAGE_KEYS.settings] || typeof snapshot[STORAGE_KEYS.settings] !== 'object') {
      await this.replaceSettings(DEFAULT_SETTINGS);
    }
    if (!snapshot[STORAGE_KEYS.rates] || typeof snapshot[STORAGE_KEYS.rates] !== 'object') {
      await this.setRates(DEFAULT_RATES);
    }
  }

  /** Возвращает список шаблонов с валидацией каждой записи. */
  async getTemplates() {
    const raw = await this.readRaw(STORAGE_KEYS.templates);
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter((item) => item && typeof item === 'object').map((item) => normalizeTemplate(item));
  }

  /**
   * Сохраняет список шаблонов (с дедупликацией id).
   * @param {Array<{id?:string,name?:string,category?:string,text?:string,createdAt?:number,updatedAt?:number}>} list
   */
  async setTemplates(list) {
    if (!Array.isArray(list)) {
      throw new Error('Некорректный список шаблонов: ожидается массив.');
    }
    const seenIds = new Set();
    const clean = list
      .filter((item) => item && typeof item === 'object')
      .map((item) => normalizeTemplate(item, { newId: seenIds.has(typeof item.id === 'string' ? item.id : '') }))
      .map((item) => {
        seenIds.add(item.id);
        return item;
      });
    await this.writeRaw(STORAGE_KEYS.templates, clean);
    return clean;
  }

  /** Возвращает действующие настройки (повреждённые значения заменяются дефолтными). */
  async getSettings() {
    const raw = await this.readRaw(STORAGE_KEYS.settings);
    return sanitizeSettings(raw && typeof raw === 'object' ? raw : DEFAULT_SETTINGS);
  }

  /**
   * Полная замена настроек с валидацией.
   * @param {object} raw авторские настройки (например, из импорта)
   */
  async replaceSettings(raw) {
    const clean = sanitizeSettings(raw);
    await this.writeRaw(STORAGE_KEYS.settings, clean);
    return clean;
  }

  /**
   * Частичное обновление настроек (merge по ключам).
   * @param {object} patch
   */
  async patchSettings(patch) {
    if (!patch || typeof patch !== 'object') {
      return this.getSettings();
    }
    const current = await this.getSettings();
    const merged = { ...current, ...patch };
    if (patch.calculator && typeof patch.calculator === 'object') {
      merged.calculator = { ...current.calculator, ...patch.calculator };
    }
    return this.replaceSettings(merged);
  }

  /** Возвращает действующие курсы валют. */
  async getRates() {
    const raw = await this.readRaw(STORAGE_KEYS.rates);
    return sanitizeRates(raw);
  }

  /**
   * Сохраняет курсы валют (полная замена с валидацией).
   * @param {object} rates
   */
  async setRates(rates) {
    const clean = sanitizeRates(rates);
    await this.writeRaw(STORAGE_KEYS.rates, clean);
    return clean;
  }

  async getProducts() {
    const raw = await this.readRaw(STORAGE_KEYS.products);
    return Array.isArray(raw) ? raw.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string' && typeof item.price === 'number' && Number.isFinite(item.price) && item.price >= 0).map(item => ({ id: item.id, name: item.name.slice(0, 200), group: typeof item.group === 'string' ? item.group.slice(0, 80) : '', price: item.price })) : [];
  }

  async setProducts(products) {
    if (!Array.isArray(products)) throw new Error('Некорректный список товаров.');
    await this.writeRaw(STORAGE_KEYS.products, products);
  }

  /** Возвращает id последнего использованного шаблона или null. */
  async getLastTemplateId() {
    const settings = await this.getSettings();
    return settings.lastTemplateId;
  }

  /** Запоминает последний использованный шаблон (для Ctrl+Shift+K). */
  async setLastTemplateId(id) {
    return this.patchSettings({ lastTemplateId: id });
  }

  /**
   * Создает резервную копию всех данных (вызывается перед любым импортом).
   * @param {string} reason — причина создания («импорт шаблонов», «импорт всех данных»)
   */
  async createBackup(reason) {
    const [templates, settings, rates, lastTemplateId, products] = await Promise.all([
      this.getTemplates(),
      this.getSettings(),
      this.getRates(),
      this.getLastTemplateId(),
      this.getProducts(),
    ]);
    const backup = Object.freeze({
      createdAt: Date.now(),
      reason: String(reason || 'резервное копирование'),
      data: { templates, settings, rates, lastTemplateId, products },
    });
    await this.writeRaw(STORAGE_KEYS.backup, backup);
    return backup;
  }

  /** Возвращает резервную копию или null, если её нет. */
  async getBackup() {
    const raw = await this.readRaw(STORAGE_KEYS.backup);
    if (!raw || typeof raw !== 'object' || !raw.data) {
      return null;
    }
    return raw;
  }

  /**
   * Восстанавливает последнюю резервную копию (кроме самой копии).
   * @returns {Promise<object>} метаданные восстановленной копии
   * @throws {Error} если копии нет или она повреждена
   */
  async restoreBackup() {
    const backup = await this.getBackup();
    if (!backup) {
      throw new Error('Резервная копия не найдена. Сначала выполните импорт.');
    }
    const data = backup.data;
    if (!Array.isArray(data.templates)) {
      throw new Error('Резервная копия повреждена: в ней нет списка шаблонов.');
    }
    await this.setTemplates(data.templates);
    await this.replaceSettings(data.settings);
    await this.setRates(data.rates && typeof data.rates === 'object' ? data.rates : DEFAULT_RATES);
    if (Array.isArray(data.products)) await this.setProducts(data.products);
    await this.writeRaw(STORAGE_KEYS.uiCommand, null);
    return backup;
  }

  /**
   * Собирает объект полного экспорта всех данных.
   */
  async exportAll() {
    const [templates, settings, rates, products] = await Promise.all([
      this.getTemplates(),
      this.getSettings(),
      this.getRates(),
      this.getProducts(),
    ]);
    return Object.freeze({
      app: 'playerok-heelper',
      format: 1,
      exportedAt: new Date().toISOString(),
      data: { templates, settings, rates, products },
    });
  }

  /**
   * Импортирует полный файл данных. Перед записью автоматически создает резервную копию.
   * Поддерживает как полный экспорт ({ app, data }), так и «сырой» объект/массив шаблонов.
   * @param {unknown} payload
   * @returns {Promise<{templates:number, importedSettings:boolean, importedRates:boolean}>}
   * @throws {Error} с понятным сообщением, если файл поврежден или имеет неверную структуру
   */
  async importAll(payload) {
    if (!payload || typeof payload !== 'object') {
      throw new Error('Файл поврежден: ожидается JSON-объект с данными.');
    }
    // Уровень 1: массив → считаем это экспортом только шаблонов.
    let data = Array.isArray(payload) ? { templates: payload } : payload;
    // Уровень 2: полный экспорт оборачивает данные в data.
    if (data.data && typeof data.data === 'object') {
      data = data.data;
    }
    if (!Array.isArray(data.templates)) {
      throw new Error('Файл поврежден: не найден список шаблонов (массив "templates").');
    }

    await this.createBackup('импорт всех данных');

    const cleanTemplates = data.templates.filter((item) => item && typeof item === 'object');
    await this.setTemplates(cleanTemplates);

    let importedSettings = false;
    if (data.settings && typeof data.settings === 'object') {
      await this.replaceSettings(data.settings);
      importedSettings = true;
    }

    let importedRates = false;
    if (data.rates && typeof data.rates === 'object') {
      await this.setRates(data.rates);
      importedRates = true;
    }

    if (Array.isArray(data.products)) await this.setProducts(data.products);

    return { templates: cleanTemplates.length, importedSettings, importedRates };
  }
}

/** Единственный экземпляр хранилища (модульная область, не глобальная переменная). */
export const store = new DataStore();
