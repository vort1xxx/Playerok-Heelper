/**
 * settings.js — вкладка «Настройки»:
 * размер шрифта, размер панели, скорость анимаций, автосохранение,
 * сброс, полный экспорт/импорт данных и восстановление резервной копии.
 */

import { debounce, downloadJson, readJsonFile, dateStamp, formatDate } from './utils.js';
import { DEFAULT_SETTINGS } from './storage.js';

export class SettingsView {
  /**
   * @param {object} deps
   * @param {HTMLElement} deps.root — корневая секция вкладки
   * @param {import('./storage.js').DataStore} deps.store
   * @param {import('./notifications.js').ToastManager} deps.toast
   * @param {(settings: object) => void} deps.onApply — применение настроек ко всему приложению
   */
  constructor({ root, store, toast, onApply }) {
    this.root = root;
    this.store = store;
    this.toast = toast;
    this.onApply = onApply;
    this.settings = { ...DEFAULT_SETTINGS };
    this.saveLive = debounce(() => this.saveCurrent(), 400);
    this.confirmAction = '';
  }

  /** Инициализация: кэш DOM, загрузка настроек, обработчики. */
  async init() {
    this.cacheDom();
    this.bindEvents();
    this.settings = await this.store.getSettings();
    this.render();
    await this.renderBackupInfo();
  }

  /** Кэширует ссылки на DOM. */
  cacheDom() {
    this.dom = {
      fontSize: this.root.querySelector('#settingFontSize'),
      fontSizeValue: this.root.querySelector('#settingFontSizeValue'),
      panelScale: this.root.querySelector('#settingPanelScale'),
      panelScaleValue: this.root.querySelector('#settingPanelScaleValue'),
      animationSpeed: this.root.querySelector('#settingAnimationSpeed'),
      animationSpeedValue: this.root.querySelector('#settingAnimationSpeedValue'),
      autoSave: this.root.querySelector('#settingAutoSave'),
      menuSide: this.root.querySelector('#settingMenuSide'),
      resetBtn: this.root.querySelector('#resetSettingsBtn'),
      exportAllBtn: this.root.querySelector('#exportAllBtn'),
      importAllBtn: this.root.querySelector('#importAllBtn'),
      fileInput: this.root.querySelector('#settingsFileInput'),
      backupInfo: this.root.querySelector('#backupInfo'),
      restoreBackupBtn: this.root.querySelector('#restoreBackupBtn'),
    };
  }

  /** Регистрирует обработчики. */
  bindEvents() {
    this.dom.fontSize.addEventListener('input', () => this.onSlider('fontSize', this.dom.fontSize));
    this.dom.panelScale.addEventListener('input', () => this.onSlider('panelScale', this.dom.panelScale));
    this.dom.animationSpeed.addEventListener('input', () => this.onSlider('animationSpeed', this.dom.animationSpeed));
    this.dom.autoSave.addEventListener('change', async () => {
      this.settings.autoSave = this.dom.autoSave.checked;
      await this.store.patchSettings({ autoSave: this.settings.autoSave });
      this.toast.success('Настройки сохранены');
    });
    this.dom.menuSide.addEventListener('change', async () => {
      this.settings.menuSide = this.dom.menuSide.checked ? 'right' : 'left';
      const saved = await this.store.patchSettings({ menuSide: this.settings.menuSide });
      this.settings = saved;
      this.onApply(saved);
      this.toast.success(saved.menuSide === 'right' ? 'Меню перенесено в правую часть' : 'Меню в левой части');
    });

    this.dom.resetBtn.addEventListener('click', async () => {
      // Двухшаговое подтверждение прямо на кнопке
      if (this.confirmAction !== 'reset') {
        this.confirmAction = 'reset';
        this.dom.resetBtn.classList.add('is-armed');
        this.dom.resetBtn.textContent = 'Точно сбросить?';
        setTimeout(() => this.disarm(), 2600);
        return;
      }
      this.disarm();
      try {
        this.settings = await this.store.patchSettings({ ...DEFAULT_SETTINGS });
        this.render();
        this.onApply(this.settings);
        this.toast.success('Настройки сброшены к стандартным');
      } catch (error) {
        this.toast.error(`Не удалось сбросить настройки: ${error.message}`);
      }
    });

    this.dom.exportAllBtn.addEventListener('click', async () => {
      try {
        const data = await this.store.exportAll();
        downloadJson(data, `heelper-all-data-${dateStamp()}.json`);
        this.toast.success('Экспорт завершен');
      } catch (error) {
        this.toast.error(`Экспорт не выполнен: ${error.message}`);
      }
    });

    this.dom.importAllBtn.addEventListener('click', () => {
      this.dom.fileInput.value = '';
      this.dom.fileInput.click();
    });

    this.dom.fileInput.addEventListener('change', async () => {
      try {
        const parsed = await readJsonFile(this.dom.fileInput.files[0]);
        await this.importAll(parsed);
      } catch (error) {
        this.toast.error(error.message);
      } finally {
        this.dom.fileInput.value = '';
      }
    });

    this.dom.restoreBackupBtn.addEventListener('click', async () => {
      if (this.confirmAction !== 'restore') {
        this.confirmAction = 'restore';
        this.dom.restoreBackupBtn.classList.add('is-armed');
        this.dom.restoreBackupBtn.textContent = 'Точно восстановить?';
        setTimeout(() => this.disarm(), 2600);
        return;
      }
      this.disarm();
      try {
        await this.store.restoreBackup();
        this.toast.success('Резервная копия восстановлена');
        // Восстановление затрагивает все модули панели — перезагружаем её, чтобы показать восстановленное состояние.
        setTimeout(() => window.location.reload(), 900);
      } catch (error) {
        this.toast.error(error.message);
      }
    });
  }

  /** Сбрасывает двухшаговое подтверждение на всех опасных кнопках. */
  disarm() {
    this.confirmAction = '';
    this.dom.resetBtn.classList.remove('is-armed');
    this.dom.resetBtn.textContent = 'Сбросить настройки';
    this.dom.restoreBackupBtn.classList.remove('is-armed');
    this.syncRestoreLabel();
  }

  /**
   * Обработчик слайдера: мгновенное применение, отложенное сохранение.
   * @param {'fontSize'|'panelScale'|'animationSpeed'} key
   * @param {HTMLInputElement} input
   */
  onSlider(key, input) {
    const value = Number(input.value);
    this.settings[key] = value;
    this.renderLabels();
    this.onApply(this.settings);
    this.saveLive();
  }

  /** Отложенное сохранение живого изменения настроек. */
  async saveCurrent() {
    try {
      const patch = {
        fontSize: this.settings.fontSize,
        panelScale: this.settings.panelScale,
        animationSpeed: this.settings.animationSpeed,
      };
      this.settings = await this.store.patchSettings(patch);
      this.toast.success('Настройки сохранены');
    } catch (error) {
      this.toast.error(`Не удалось сохранить настройки: ${error.message}`);
    }
  }

  /** Синхронизирует элементы вкладки с настройками. */
  render() {
    this.dom.fontSize.value = String(this.settings.fontSize);
    this.dom.panelScale.value = String(this.settings.panelScale);
    this.dom.animationSpeed.value = String(this.settings.animationSpeed);
    this.dom.autoSave.checked = this.settings.autoSave;
    this.dom.menuSide.checked = this.settings.menuSide === 'right';
    this.renderLabels();
  }

  /** Обновляет подписи к слайдерам. */
  renderLabels() {
    this.dom.fontSizeValue.textContent = `${this.settings.fontSize}%`;
    this.dom.panelScaleValue.textContent = `${this.settings.panelScale}%`;
    this.animationLabel();
  }

  /** Подпись скорости анимаций: 0% — анимации отключены. */
  animationLabel() {
    const speed = Number(this.settings.animationSpeed);
    this.dom.animationSpeedValue.textContent = speed === 0 ? 'Отключены' : `${speed}%`;
  }

  /** Полный импорт данных с автоматическим резервным копированием. */
  async importAll(parsed) {
    const summary = await this.store.importAll(parsed);
    this.toast.success(
      'Импорт завершен. Резервная копия создана.',
      { duration: 3600 },
    );
    // Данные могли затронуть все модули и вкладку — проще всего перезагрузить панель с сохраненными данными.
    setTimeout(() => window.location.reload(), 1200);
  }

  /** Показывает дату последней резервной копии. */
  async renderBackupInfo() {
    try {
      const backup = await this.store.getBackup();
      if (backup) {
        this.dom.backupInfo.textContent = `Последняя копия: ${formatDate(backup.createdAt)} (${backup.reason}).`;
        this.dom.restoreBackupBtn.disabled = false;
      } else {
        this.dom.backupInfo.textContent = 'Резервных копий пока нет — они создаются автоматически перед любым импортом.';
        this.dom.restoreBackupBtn.disabled = true;
      }
    } catch {
      this.dom.backupInfo.textContent = 'Не удалось прочитать резервную копию.';
    }
  }

  /** Перезаписывает текст кнопки восстановления при повторном рендере. */
  syncRestoreLabel() {
    this.dom.restoreBackupBtn.textContent = 'Восстановить резервную копию';
  }
}
