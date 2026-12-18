'use strict';

// ---------- Утилиты ----------

// Возвращает value, если оно входит в список допустимых, иначе fallback.
// (Не называем функцию normalize — в js/guard.js уже есть глобальная normalize.)
function pickAllowed(value, allowed, fallback) {
	return allowed.includes(value) ? value : fallback;
}

// ---------- Тема ----------

const THEMES = ['auto', 'light', 'dark'];
const THEME_LABELS = { auto: '◐ Тема: авто', light: '☀ Светлая', dark: '🌙 Тёмная' };

const themeBtn = document.getElementById('theme');

// Кеш текущего выбора: позволяет переключать тему без чтения из storage.
// Важно: изменяется ТОЛЬКО через setTheme/renderTheme, синхронно до await, —
// иначе при быстрых кликах чтение и запись разнесутся по времени и шаг потеряется.
let currentTheme = 'auto';

// Синхронизирует тему разом: кеш, атрибут документа и подпись кнопки.
function renderTheme(value) {
	currentTheme = pickAllowed(value, THEMES, 'auto');

	if (currentTheme === 'auto') {
		delete document.documentElement.dataset.theme;
	} else {
		document.documentElement.dataset.theme = currentTheme;
	}

	themeBtn.textContent = THEME_LABELS[currentTheme];
}

async function setTheme(mode) {
	// фиксируем кеш синхронно, до await: второй клик, пришедший раньше,
	// чем разрешится запись в storage, вычислит следующее значение уже отсюда
	currentTheme = pickAllowed(mode, THEMES, 'auto');
	await browser.storage.local.set({ theme: mode });
	renderTheme(mode);
}

function cycleTheme() {
	const next = THEMES[(THEMES.indexOf(currentTheme) + 1) % THEMES.length];
	setTheme(next);
}

// ---------- Элементы ----------

const CATEGORY_KEYS = ['phone', 'email', 'card', 'key', 'ip', 'address', 'name', 'nameOnly'];

const els = {
	mode: document.querySelectorAll('input[name="mode"]'),
	cat: CATEGORY_KEYS.map(k => ({ k, el: document.getElementById('cat-' + k) })),
	ipPrivate: document.getElementById('opt-ipprivate'),
	nameCase: document.getElementById('opt-namecase'),
	skipAuth: document.getElementById('opt-skipauth'),
	sites: document.getElementById('sites'),
	rules: document.getElementById('rules'),
	add: document.getElementById('add'),
	save: document.getElementById('save'),
	status: document.getElementById('status')
};

const REGEX_ERROR_MSG = 'Ошибка в регулярке — наведите на поле «Найти»';

let statusTimer;

function setStatus(text, cls, title) {
	els.status.textContent = text;
	els.status.className = cls || '';
	els.status.classList.toggle('has-title', !!title);
	els.status.title = title || '';

	if (statusTimer) {
		clearTimeout(statusTimer);
		statusTimer = null;
	}
	// гасим только информационные сообщения (пустой текст);
	// ошибка валидации висит, пока её не исправят
	if (!text) {
		statusTimer = setTimeout(() => {
			statusTimer = null;
			setStatus('');
		}, 3000);
	}
}

// ---------- Загрузка в форму ----------

// Заливает внешние настройки в контролы формы.
// Таблицу правил не трогаем: там может быть несохранённый черновик
// пользователя, затирать его чужим изменением нельзя.
function applyForm(st) {
	els.mode.forEach(r => { r.checked = r.value === st.mode; });
	els.cat.forEach(({ k, el }) => { el.checked = st.cats[k] !== false; });
	els.ipPrivate.checked = st.ipPrivate === true;
	els.nameCase.checked = st.nameCase === true;
	els.skipAuth.checked = st.skipAuth !== false;
	// Список исключённых сайтов — тоже свободный текст с возможным черновиком,
	// поэтому заливаем только если пользователь прямо сейчас его не редактирует
	if (document.activeElement !== els.sites) {
		els.sites.value = (st.sites || []).join('\n');
	}
}

// Один запрос на всё: и тема, и настройки. normalize приходит из js/guard.js —
// единственная нормализация на весь проект.
// Слушатель кнопки вешаем только после инициализации кеша: клик до того,
// как прочитан сохранённый выбор, перезаписал бы его дефолтным 'auto'.
browser.storage.local.get().then(s => {
	renderTheme(s.theme);
	themeBtn.addEventListener('click', cycleTheme);

	const st = normalize(s);
	applyForm(st);
	renderRules(st.custom);
	validateLive(); // если сохранённые правила уже с ошибками — показать сразу
});

// Настройки могут измениться извне (например, из попапа), пока страница открыта.
// Без этого «Сохранить» на странице записало бы устаревшие значения
// поверх свежих из попапа.
// Своё сохранение тоже триггерит onChanged, но это безвредно:
// контролы равны сохранённым значениям, заливка их не изменит.
browser.storage.onChanged.addListener((changes, area) => {
	if (area !== 'local') return;
	if (changes.theme) renderTheme(changes.theme.newValue);
	if (changes.mode || changes.cats || changes.ipPrivate || changes.nameCase || changes.sites || changes.skipAuth) {
		browser.storage.local.get().then(s => applyForm(normalize(s)));
	}
});

// ---------- Таблица правил ----------

// Ссылки на поля строки: избавляют collectRules от повторных querySelector
// и делают обращение к колонкам явным (find / replace / regex).
const rowRefs = new WeakMap();

function renderRules(list) {
	els.rules.replaceChildren();
	for (const r of list) addRow(r);
}

function makeCell(child) {
	const td = document.createElement('td');
	td.append(child);
	return td;
}

function makeTextInput(value) {
	const input = document.createElement('input');
	input.type = 'text';
	input.value = value || '';
	input.className = 'rule-input'; // ширина задаётся в CSS страницы, не инлайном
	return input;
}

function addRow(r) {
	const tr = document.createElement('tr');

	const inFind = makeTextInput(r.find);
	const inRepl = makeTextInput(r.replace);

	const inRe = document.createElement('input');
	inRe.type = 'checkbox';
	inRe.checked = !!r.regex;

	const btnDel = document.createElement('button');
	btnDel.type = 'button';
	btnDel.textContent = '✕';
	btnDel.title = 'Удалить правило';
	btnDel.addEventListener('click', () => {
		tr.remove();
		validateLive();
	});

	tr.append(makeCell(inFind), makeCell(inRepl), makeCell(inRe), makeCell(btnDel));
	rowRefs.set(tr, { inFind, inRepl, inRe });
	els.rules.append(tr);
}

els.add.addEventListener('click', () => {
	addRow({ find: '', replace: '', regex: false });
	validateLive();
});

// ---------- Валидация регулярок ----------

const DANGER_OUTLINE = '2px solid var(--danger)';

function setFieldError(input, msg) {
	input.title = msg;
	input.style.outline = DANGER_OUTLINE;
}

function clearFieldError(input) {
	input.title = '';
	input.style.outline = '';
}

// Проверяет шаблон и подсвечивает поле. Возвращает текст ошибки или null.
function checkRegex(input, pattern) {
	try {
		new RegExp(pattern);
		clearFieldError(input);
		return null;
	} catch (e) {
		setFieldError(input, e.message); // точная причина от движка JS
		return e.message;
	}
}

function collectRules() {
	const out = [];
	for (const tr of els.rules.children) {
		const { inFind, inRepl, inRe } = rowRefs.get(tr);
		const find = inFind.value.trim();
		const replace = inRepl.value;
		if (!find || !replace) continue; // недописанное правило не блокирует сохранение
		if (inRe.checked) {
			const msg = checkRegex(inFind, find);
			if (msg) return { rules: out, error: { tr, msg } };
		}
		out.push({ find, replace, regex: inRe.checked });
	}
	return { rules: out, error: null };
}

function validateLive() {
	const { error } = collectRules();
	els.save.disabled = !!error;
	if (error) setStatus(REGEX_ERROR_MSG, 'status-err', error.msg);
	else setStatus('');
}

// проверка при наборе текста в поле «Найти»
els.rules.addEventListener('input', e => {
	const inp = e.target;
	if (inp.type !== 'text') return;
	const refs = rowRefs.get(inp.closest('tr'));
	if (!refs || inp !== refs.inFind) return; // только колонка «Найти»
	if (refs.inRe.checked) checkRegex(inp, inp.value.trim());
	else clearFieldError(inp);
	validateLive();
});

// проверка при включении/выключении галочки «Регулярка»
els.rules.addEventListener('change', e => {
	if (e.target.type === 'checkbox') validateLive();
});

// ---------- Сохранение ----------

els.save.addEventListener('click', async () => {
	const { rules: savedRules, error } = collectRules();
	if (error) {
		error.tr.scrollIntoView({ block: 'center' });
		rowRefs.get(error.tr).inFind.focus();
		setStatus(REGEX_ERROR_MSG, 'status-err', error.msg);
		return;
	}
	const checkedMode = [...els.mode].find(r => r.checked);
	const mode = checkedMode ? checkedMode.value : DEFAULTS.mode;
	// sites — плоский ключ, как mode/cats: попап перезаписывает только свой,
	// и чужие значения не затираются
	await browser.storage.local.set({
		mode,
		cats: Object.fromEntries(els.cat.map(({ k, el }) => [k, el.checked])),
		ipPrivate: els.ipPrivate.checked,
		nameCase: els.nameCase.checked,
		skipAuth: els.skipAuth.checked,
		sites: els.sites.value.split('\n')
			.map(x => x.trim())
			.filter(x => x && !x.startsWith('#')),
		custom: savedRules
	});
	setStatus('Сохранено ✓', 'status-ok');
});
