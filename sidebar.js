/**
 * sidebar.js — главный модуль боковой панели.
 * Собирает приложение: вкладки, тема/настройки, горячие клавиши,
 * команды из фонового скрипта.
 */

import { store, STORAGE_KEYS } from './storage.js';
import { ToastManager } from './notifications.js';
import { CalculatorView } from './calculator.js';
import { CurrencyView } from './currency.js';
import { SettingsView } from './settings.js';

/** Допустимые вкладки приложения. */
const TABS = new Set(['calculator', 'currency', 'settings']);

/** Максимальный «возраст» команды из фонового скрипта, мс. */
const COMMAND_MAX_AGE = 15000;

class App {
  constructor() {
    this.dom = {
      nav: document.querySelector('#sidenav'),
      views: {
        calculator: document.querySelector('#view-calculator'),
        currency: document.querySelector('#view-currency'),
        settings: document.querySelector('#view-settings'),
      },
    };
  }

  /** Точка входа: инициализация всех модулей панели. */
  async init() {
    await store.ensureDefaults();
    this.toast = new ToastManager('#toastStack');
    this.settings = await store.getSettings();
    this.applyAppearance(this.settings);

    // Представления вкладок
    const shared = { store, toast: this.toast };
    this.calculatorView = new CalculatorView({ ...shared, root: this.dom.views.calculator });
    this.currencyView = new CurrencyView({ ...shared, root: this.dom.views.currency });
    this.settingsView = new SettingsView({
      ...shared,
      root: this.dom.views.settings,
      onApply: (settings) => {
        this.settings = settings;
        this.applyAppearance(settings);
      },
    });

    this.bindNav();
    this.bindRuntimeMessages();
    this.bindLocalShortcuts();

    // Вкладки подключаются лениво внутри switchTab().
    await this.switchTab(this.settings.lastTab);

    await this.consumePendingCommand();
  }

  /** Открывает вкладку по имени и запоминает выбор. */
  async switchTab(tab) {
    if (!TABS.has(tab)) {
      tab = 'calculator';
    }
    // Ленивая инициализация вкладок с тяжелой загрузкой данных
    if (tab === 'calculator' && !this.calculatorReady) {
      await this.calculatorView.init();
      this.calculatorReady = true;
    }
    if (tab === 'currency' && !this.currencyReady) {
      await this.currencyView.init();
      this.currencyReady = true;
    }
    if (tab === 'settings' && !this.settingsReady) {
      await this.settingsView.init();
      this.settingsReady = true;
    }

    for (const [name, view] of Object.entries(this.dom.views)) {
      view.classList.toggle('is-active', name === tab);
    }
    this.dom.nav.querySelectorAll('.sidenav__item').forEach((item) => {
      item.classList.toggle('is-active', item.dataset.tab === tab);
    });
    this.settings = await store.patchSettings({ lastTab: tab });
  }

  /** Клики по вертикальному меню. */
  bindNav() {
    this.dom.nav.addEventListener('click', (event) => {
      const item = event.target.closest('.sidenav__item');
      if (!item) {
        return;
      }
      this.switchTab(item.dataset.tab);
    });
  }

  /** Сообщения от фонового скрипта (горячие клавиши). */
  bindRuntimeMessages() {
    browser.runtime.onMessage.addListener(async (message) => {
      await this.handleCommand(message);
      // Команда доставлена «живым» сообщением — снимаем её с очереди в хранилище,
      // чтобы она не повторилась при переоткрытии панели.
      try {
        await store.writeRaw(STORAGE_KEYS.uiCommand, null);
      } catch {
        // Не критично: устаревшая команда всё равно будет отброшена по времени.
      }
    });
  }

  /**
   * Выполняет команду, пришедшую из background.js или из хранилища.
   * @param {{ type?: string, tab?: string }} message
   */
  async handleCommand(message) {
    if (!message || typeof message !== 'object' || typeof message.type !== 'string') {
      return;
    }
    switch (message.type) {
      case 'heelper:switch-tab':
        await this.switchTab(message.tab);
        break;
      default:
        break;
    }
  }

  /**
   * Забирает команду, которую фоновый скрипт положил в storage.local
   * в тот момент, когда панель была закрыта.
   */
  async consumePendingCommand() {
    try {
      const stored = await store.readRaw(STORAGE_KEYS.uiCommand);
      if (!stored || typeof stored !== 'object' || typeof stored.type !== 'string') {
        return;
      }
      await store.writeRaw(STORAGE_KEYS.uiCommand, null);
      const fresh = typeof stored.ts === 'number' && Date.now() - stored.ts < COMMAND_MAX_AGE;
      if (fresh) {
        await this.handleCommand(stored);
      }
    } catch (error) {
      console.warn('sidebar.js: не удалось прочитать отложенную команду.', error);
    }
  }

  /** Локальные горячие клавиши, работающие внутри открытой панели. */
  bindLocalShortcuts() {
    document.addEventListener('keydown', async (event) => {
      if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) {
        return;
      }
      switch (event.code) {
        case 'KeyC':
          event.preventDefault();
          await this.switchTab('calculator');
          break;
        case 'KeyS':
          // Ctrl+Shift+S обрабатывается браузером (_execute_sidebar_action),
          // но внутри панели дублируем действие переключением.
          event.preventDefault();
          try {
            await browser.sidebarAction.toggle();
          } catch {
            // Не критично: панель может быть закрыта браузером по-своему.
          }
          break;
        default:
          break;
      }
    });
  }

  /**
   * Применяет настройки внешнего вида через CSS-переменные:
   *  --font-scale  — размер шрифта;
   *  --panel-scale — общий размер панели (масштаб интерфейса);
   *  --anim-speed  — скорость анимаций (0 — отключены).
   *  data-menu-side — сторона вертикального меню (left/right).
   * @param {{ fontSize:number, panelScale:number, animationSpeed:number, menuSide:string }} settings
   */
  applyAppearance(settings) {
    const docStyle = document.documentElement.style;
    docStyle.setProperty('--font-scale', (settings.fontSize / 100).toFixed(2));
    docStyle.setProperty('--panel-scale', (settings.panelScale / 100).toFixed(2));
    docStyle.setProperty('--anim-speed', (settings.animationSpeed / 100).toFixed(2));
    document.documentElement.dataset.menuSide = settings.menuSide === 'right' ? 'right' : 'left';
  }
}

const app = new App();
app.init().catch((error) => {
  console.error('Playerok Heelper: критическая ошибка инициализации панели.', error);
  // Баннер собирается через DOM API, сообщение — через textContent (безопасно).
  const banner = document.createElement('div');
  banner.className = 'init-error';
  banner.textContent = `Ошибка инициализации панели: ${error.message}`;
  document.body.prepend(banner);
});
