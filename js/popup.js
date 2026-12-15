'use strict';

// ---------- Утилиты ----------

// Возвращает value, если оно входит в список допустимых, иначе fallback.
// (Не называем функцию normalize — в js/guard.js уже есть глобальная normalize.)
function pickAllowed(value, allowed, fallback) {
	return allowed.includes(value) ? value : fallback;
}

// ---------- Тема ----------

const THEMES = ['auto', 'light', 'dark'];
const THEME_ICONS = { auto: '◐', light: '☀', dark: '🌙' };

const themeBtn = document.getElementById('theme');

// Кеш текущего выбора: позволяет переключать тему без чтения из storage.
// Важно: изменяется ТОЛЬКО через setTheme/renderTheme, синхронно до await, —
// иначе при быстрых кликах чтение и запись разнесутся по времени и шаг потеряется.
let currentTheme = 'auto';

// Синхронизирует тему разом: кеш, атрибут документа и значок кнопки.
function renderTheme(value) {
	currentTheme = pickAllowed(value, THEMES, 'auto');

	if (currentTheme === 'auto') {
		delete document.documentElement.dataset.theme;
	} else {
		document.documentElement.dataset.theme = currentTheme;
	}

	themeBtn.textContent = THEME_ICONS[currentTheme];
	return currentTheme;
}

async function loadTheme() {
	const { theme } = await browser.storage.local.get('theme');
	renderTheme(theme);
}

async function setTheme(mode) {
	// фиксируем кеш синхронно, до await: второй клик, пришедший раньше,
	// чем разрешится запись в storage, вычислит следующее значение уже отсюда
	currentTheme = pickAllowed(mode, THEMES, 'auto');
	await browser.storage.local.set({ theme: mode });
	renderTheme(mode);
}

async function cycleTheme() {
	const next = THEMES[(THEMES.indexOf(currentTheme) + 1) % THEMES.length];
	await setTheme(next);
}

// Тема может измениться извне (например, из страницы настроек),
// пока попап открыт — держим кеш и значок в актуальном состоянии.
browser.storage.onChanged.addListener((changes, area) => {
	if (area === 'local' && changes.theme) renderTheme(changes.theme.newValue);
});

// Начальное состояние — по сохранённому выбору.
// Слушатель вешаем только после инициализации кеша: клик до того,
// как прочитан сохранённый выбор, перезаписал бы его дефолтным 'auto'.
loadTheme().then(() => {
	themeBtn.addEventListener('click', cycleTheme);
});

// ---------- Режим ----------

// ВАЖНО: список режимов дублируется в js/guard.js (MODES) и js/options.js.
// popup.js не подключает guard.js, поэтому держит свой экземпляр.
const MODES = ['warn', 'auto', 'off'];
const DEFAULT_MODE = 'warn';

const modeRadios = document.querySelectorAll('input[name="mode"]');

browser.storage.local.get('mode').then(({ mode }) => {
	const value = pickAllowed(mode, MODES, DEFAULT_MODE);
	const radio = document.querySelector(`input[name="mode"][value="${value}"]`);
	if (radio) radio.checked = true;
});

modeRadios.forEach(radio => {
	radio.addEventListener('change', () => browser.storage.local.set({ mode: radio.value }));
});

// ---------- Исключённые сайты ----------

// Кнопка-переключатель «не проверять на этом сайте».
// sites хранится плоским ключом, как mode: попап перезаписывает только свой.
// Прав tabs не нужно: хост сообщает контент-скрипт через 'whoami'.
const siteBtn = document.getElementById('siteToggle');
let siteHost = null;

(async () => {
	try {
		const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
		const res = await browser.tabs.sendMessage(tab.id, { type: 'whoami' });
		if (!res || !res.host) return;
		siteHost = res.host;
		const { sites } = await browser.storage.local.get('sites');
		const excluded = Array.isArray(sites) && sites.includes(siteHost);
		siteBtn.textContent = excluded ? 'Включить на этом сайте' : 'Не проверять на этом сайте';
		siteBtn.hidden = false;
	} catch (e) {
		// служебная страница (about:*, новая вкладка) — контента нет,
		// кнопка остаётся скрытой
	}
})();

siteBtn.addEventListener('click', async () => {
	if (!siteHost) return;
	const { sites } = await browser.storage.local.get('sites');
	const list = Array.isArray(sites) ? sites.slice() : [];
	if (list.includes(siteHost)) {
		list.splice(list.indexOf(siteHost), 1);
		siteBtn.textContent = 'Не проверять на этом сайте';
	} else {
		list.push(siteHost);
		siteBtn.textContent = 'Включить на этом сайте';
	}
	await browser.storage.local.set({ sites: list });
});

// ---------- Настройки ----------

document.getElementById('opts').addEventListener('click', () => browser.runtime.openOptionsPage());
