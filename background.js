/**
 * background.js — фоновый скрипт (event page, Manifest V3 для Firefox).
 *
 * Отвечает за:
 *  - горячие клавиши (commands): открытие панели/вкладок;
 *  - инициализацию данных при первом запуске;
 *  - передачу команд в боковую панель.
 *
 * Панель могла быть закрыта в момент нажатия горячей клавиши, поэтому команда
 * дублируется в storage.local (ключ uiCommand) и забирается панелью при загрузке.
 */

/** Ключ в storage.local, через который передаются команды панели. */
const UI_COMMAND_KEY = 'uiCommand';

/** Разделение команд на вкладки боковой панели. */
const COMMAND_TABS = new Map([
  ['open-calculator', 'calculator'],
]);

/** Максимальный «возраст» команды в storage, мс. */
const COMMAND_MAX_AGE = 15000;

/**
 * Открывает боковую панель (если закрыта — откроется, если открыта — останется открытой).
 */
async function ensureSidebarOpen() {
  try {
    await browser.sidebarAction.open();
  } catch (error) {
    console.warn('Playerok Heelper: не удалось открыть боковую панель.', error);
  }
}

/**
 * Передает команду панели: активная панель получает сообщение,
 * закрытая — заберет команду из хранилища при следующем запуске.
 * @param {{ type: string, tab?: string }} payload
 */
async function sendToSidebar(payload) {
  try {
    await browser.storage.local.set({ [UI_COMMAND_KEY]: { ...payload, ts: Date.now() } });
  } catch (error) {
    console.warn('Playerok Heelper: не удалось записать команду в хранилище.', error);
  }
  try {
    await browser.runtime.sendMessage(payload);
  } catch {
    // Панель закрыта или сообщения некому слушать — команда выполнится при её открытии.
  }
}

browser.runtime.onInstalled.addListener(async (details) => {
  if (details?.reason === 'install') {
    // Приветственное системное уведомление (использует разрешение notifications).
    try {
      await browser.notifications.create('ph-welcome', {
        type: 'basic',
        iconUrl: browser.runtime.getURL('icons/icon.svg'),
        title: 'Playerok Heelper установлен',
        message: 'Нажмите кнопку дополнения или Ctrl+Shift+S, чтобы открыть боковую панель.',
      });
    } catch (error) {
      console.warn('Playerok Heelper: приветственное уведомление не показано.', error);
    }
  }
});

browser.runtime.onStartup?.addListener(async () => {
  // Полная инициализация выполняется панелью; здесь только уборка устаревших команд.
  try {
    const stored = await browser.storage.local.get(UI_COMMAND_KEY);
    const command = stored[UI_COMMAND_KEY];
    if (command && (typeof command.ts !== 'number' || Date.now() - command.ts > COMMAND_MAX_AGE)) {
      await browser.storage.local.set({ [UI_COMMAND_KEY]: null });
    }
  } catch (error) {
    console.warn('Playerok Heelper: очистка устаревших команд не выполнена.', error);
  }
});

browser.commands.onCommand.addListener(async (command) => {
  const tab = COMMAND_TABS.get(command);
  if (!tab) {
    // '_execute_sidebar_action' обрабатывается самим браузером.
    return;
  }
  await ensureSidebarOpen();
  await sendToSidebar({ type: 'heelper:switch-tab', tab });
});
