'use strict';

let settings = null;
const fields = new Set();
const pass = { key: false, submit: false, click: false };
let activeBar = null;

function load() { return browser.storage.local.get().then(s => { settings = normalize(s); }); }

load().then(() => {
	attachAll();
	const mo = new MutationObserver(muts => {
		// собственные оверлеи не триггерят полный обход DOM
		if (muts.every(m => m.target.closest && m.target.closest('.ghi-overlay'))) return;
		clearTimeout(attachAll._t); attachAll._t = setTimeout(attachAll, 300);
	});
	mo.observe(document.documentElement, { childList: true, subtree: true });
	document.addEventListener('keydown', onKey, true);
	document.addEventListener('submit', onSubmit, true);
	document.addEventListener('click', onClick, true);
	document.addEventListener('focusin', onFocusIn, true);
	// любой скролл (поле, его обёртка, страница) — полный рендер:
	// пересчитывает и позицию оверлея, и его прокрутку
	document.addEventListener('scroll', renderAll, { capture: true, passive: true });
	window.addEventListener('resize', renderAll);
	// каретка может прокручивать поле мимо scroll- события (плавный скролл
	// сайта, скролл обёртки) — догоняем по selectionchange
	let selTicking = false;
	document.addEventListener('selectionchange', () => {
		if (selTicking) return;
		selTicking = true; // гасим поток событий до ближайшего кадра
		requestAnimationFrame(() => {
			selTicking = false;
			const f = document.activeElement;
			if (f && f._ghi) renderField(f);
		});
	});
	// страховка: синхронизация после нажатия любой клавиши и после клика в поле —
	// событие приходит уже после того, как каретка устоялась и поле доскроллилось
	const syncActive = () => {
		const f = document.activeElement;
		if (f && f._ghi) renderField(f);
	};
	document.addEventListener('keyup', syncActive, true);
	document.addEventListener('pointerup', syncActive, true);
});

// Перечитываем настройки только при реальном изменении настроек, а не при любом
// обновлении storage (например, смена темы из попапа не должна рендерить все поля).
// sites — тоже настройка: добавили/убрали домен в списке исключений,
// вкладки с ним затихают/оживают без перезагрузки.
const SETTINGS_KEYS = ['mode', 'cats', 'ipPrivate', 'nameCase', 'custom', 'sites', 'skipAuth'];
browser.storage.onChanged.addListener((changes, area) => {
	if (area !== 'local') return;
	if (!SETTINGS_KEYS.some(k => changes[k])) return;
	load().then(() => {
		// attachAll нужен наравне с рендером: поле авторизации, пропущенное при
		// включённом skipAuth, в fields не состоит — после выключения галочки
		// его надо не перерисовать, а присоединить заново
		attachAll();
		fields.forEach(renderField);
	});
});

function isEditable(el) {
	if (!(el instanceof HTMLElement)) return false;
	if (el.tagName === 'TEXTAREA') return true;
	if (el.tagName === 'INPUT') {
		const t = (el.getAttribute('type') || 'text').toLowerCase();
		return ['text', 'search', 'url', 'email', 'tel'].includes(t);
	}
	return el.isContentEditable === true;
}

// Поля авторизации: name/id совпадает с типовыми логиночными.
// Регистр не важен (name="Email" и name="email" — одно и то же).
// id проверяем наравне с name: на части сайтов логин задаётся только идентификатором.
// Функция чистая — только «похоже ли поле на логиночное»;
// решение «пропускать ли такие поля» (skipAuth) проверяется на местах вызова.
const AUTH_FIELD_RE = /^(email|e-mail|login|log|user|username|account|tel|phone)$/i;

function isAuthField(el) {
	const key = (el.getAttribute('name') || el.getAttribute('id') || '').trim();
	return !!key && AUTH_FIELD_RE.test(key);
}

const CE_SELECTOR = 'textarea, input, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]';

function attachAll() {
	if (!settings) return;
	document.querySelectorAll(CE_SELECTOR)
		.forEach(el => { if (isEditable(el) && !fields.has(el)) attach(el); });
}

function attach(el) {
	if (settings.skipAuth && isAuthField(el)) return; // логин на форме входа не подсвечиваем
	fields.add(el);
	ro.observe(el);
	el.addEventListener('input', () => requestAnimationFrame(() => renderField(el)));
	el.addEventListener('scroll', () => syncOverlayScroll(el), { passive: true });
	// каретка ходит стрелками/End/Home мимо input; документный selectionchange
	// в Firefox для полей не срабатывает — ловим событие на самом поле
	el.addEventListener('selectionchange', () => requestAnimationFrame(() => renderField(el)));
	renderField(el);
}


// ---------- Подсветка (overlay над textarea/input) ----------

function makeOverlay(field) {
	const o = document.createElement('div');
	o.className = 'ghi-overlay';
	const inner = document.createElement('div');
	inner.className = 'ghi-inner';
	o.appendChild(inner);
	document.documentElement.appendChild(o);
	field._ghi = o;
	return o;
}

function positionOverlay(field) {
	const o = field._ghi;
	const r = field.getBoundingClientRect();
	o.style.left = r.left + 'px';
	o.style.top = r.top + 'px';
	o.style.width = r.width + 'px';
	o.style.height = r.height + 'px';
}

function copyStyles(o, f) {
	const cs = getComputedStyle(f);
	const inner = o.firstChild;
	// Firefox возвращает '' для shorthand font, если хоть одно подсвойство initial
	// (типично: line-height: normal). Копируем подсвойства — они вычисляются всегда.
	o.style.fontFamily = cs.fontFamily;
	o.style.fontSize = cs.fontSize;
	o.style.fontWeight = cs.fontWeight;
	o.style.fontStyle = cs.fontStyle;
	o.style.lineHeight = cs.lineHeight;
	o.style.letterSpacing = cs.letterSpacing;
	o.style.wordSpacing = cs.wordSpacing;
	o.style.textIndent = cs.textIndent;
	o.style.textTransform = cs.textTransform;
	o.style.textAlign = cs.textAlign;
	o.style.border = cs.borderTopWidth + ' solid transparent'; // чтобы текст совпадал с полем
	o.style.boxSizing = 'border-box';
	o.style.direction = cs.direction;
	// Паддинги — только на inner. Если продублировать их на оверлее, правый
	// отступ сложится дважды: контентная ширина станет меньше на паддинг,
	// длинное слово перенесётся на символ раньше, и всё после первого
	// переноса уедет вправо ровно на эту величину.
	o.style.padding = '0';
	// скроллбар textarea съедает ширину контента; у оверлея его нет —
	// компенсируем правым паддингом inner, чтобы переносы совпадали
	const delta = f.offsetWidth - f.clientWidth; // бордеры + скроллбар (если есть)
	const borders = parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
	const sb = Math.max(0, delta - borders);
	inner.style.paddingTop = cs.paddingTop;
	inner.style.paddingRight = 'calc(' + cs.paddingRight + ' + ' + sb + 'px)';
	inner.style.paddingBottom = cs.paddingBottom;
	inner.style.paddingLeft = cs.paddingLeft;
}

function renderField(f) {
	if (!f.isConnected) { fields.delete(f); removeOverlay(f); return; }
	if (!settings) return;
	// сайт из списка исключений: подсветки нет вообще
	if (isSiteExcluded(settings)) { removeOverlay(f); return; }
	const t = f.tagName === 'INPUT' ? (f.getAttribute('type') || 'text').toLowerCase() : null;
	// email включён: оверлей нужен и там, автозаполнение браузера не мешает подсветке
	const canOverlay = f.tagName === 'TEXTAREA' || ['text', 'search', 'url', 'email', 'tel'].includes(t);
	if (!canOverlay) { removeOverlay(f); return; }
	const o = f._ghi || makeOverlay(f);
	positionOverlay(f);
	copyStyles(o, f);
	const inner = o.firstChild;
	// whiteSpace ставим на inner: у него есть своё CSS-правило, поэтому
	// инлайн на оверлее-родителе оно бы перекрыло и не сработало.
	// Для INPUT — pre (однострочное поле не переносит текст, а скроллится),
	// для textarea — pre-wrap, как в самом поле.
	inner.style.whiteSpace = f.tagName === 'INPUT' ? 'pre' : 'pre-wrap';
	const matches = findGuard(f.value, settings);
	let html = '', pos = 0;
	for (const m of matches) {
		html += esc(f.value.slice(pos, m.start));
		html += '<span class="ghi-hl ghi-t-' + m.type + '">' + esc(m.text) + '</span>';
		pos = m.end;
	}
	html += esc(f.value.slice(pos));
	inner.innerHTML = html;
	if (f.tagName === 'INPUT') {
		inner.style.transform = 'translateX(' + (-f.scrollLeft) + 'px)';
		o.scrollTop = 0;
	} else {
		// textarea: синхронизируем и вертикальную, и горизонтальную прокрутку.
		// Горизонтальная возникает, когда длинное слово без пробелов не влезает
		// в строку: pre-wrap рвёт только по пробелам, каретка уходит за край,
		// и браузер прокручивает поле за ней (scrollLeft > 0). Пробел переносит
		// слово и сбрасывает scrollLeft — отсюда «залипание» ровно до пробела.
		o.scrollTop = f.scrollTop;
		inner.style.transform = 'translateX(' + (-f.scrollLeft) + 'px)';
	}
}

function syncOverlayScroll(f) { if (f._ghi) renderField(f); }
function removeOverlay(f) { if (f._ghi) { f._ghi.remove(); delete f._ghi; } }

// Сайты часто сами меняют высоту поля (авто-растущий ввод): наш рендер
// по input может отработать раньше пересчёта высоты, и отдельного
// события после этого уже не будет — догоняем через ResizeObserver.
const ro = new ResizeObserver(entries => {
	for (const e of entries) if (e.target._ghi) renderField(e.target);
});

function renderAll() { fields.forEach(f => { if (f._ghi) renderField(f); }); }

// ---------- Чтение и замена текста ----------

function getText(f) {
	return f.value !== undefined ? f.value : buildIndex(f).text;
}

function setNativeValue(f, value) {
	const proto = f instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
	Object.getOwnPropertyDescriptor(proto, 'value').set.call(f, value);
	f.dispatchEvent(new Event('input', { bubbles: true }));
}

function buildIndex(root) {
	let text = ''; const parts = [];
	const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	let n;
	while ((n = w.nextNode())) { parts.push({ n, start: text.length }); text += n.data; }
	return { text, parts };
}

function locate(parts, idx) {
	for (const p of parts) {
		const end = p.start + p.n.data.length;
		if (idx >= p.start && idx <= end) return { n: p.n, off: idx - p.start };
	}
	return null;
}

function ceReplace(root, matches) {
	// Индекс перестраивается на КАЖДОЙ замене: deleteContents расщепляет
	// текстовые узлы и сдвигает смещения, старый индекс после первого
	// deleteContents становится невалидным — остальные находки в том же
	// узле молча потерялись бы. Замен идёт обычно единицы — квадратичность
	// не страшна, а корректность восстанавливается полностью.
	for (let i = matches.length - 1; i >= 0; i--) {
		const m = matches[i];
		const { parts } = buildIndex(root); // заново после каждого replace
		const s = locate(parts, m.start), e = locate(parts, m.end);
		if (!s || !e) continue;
		const r = document.createRange();
		r.setStart(s.n, s.off);
		r.setEnd(e.n, e.off);
		r.deleteContents();
		r.insertNode(document.createTextNode(buildMasked(m.text, [m])));
	}
}

function applyTo(f, matches) {
	if (!matches.length) return;
	if (f.value !== undefined) setNativeValue(f, buildMasked(f.value, matches));
	else { ceReplace(f, matches); f.dispatchEvent(new InputEvent('input', { bubbles: true })); }
}

// ---------- Перехват отправки ----------

// Последнее активное поле ввода — для чатов, где отправка кнопкой без формы
let lastField = null;
function onFocusIn(e) {
	if (isEditable(e.target)) lastField = e.target;
}

// Кнопки отправки: внутри формы — любая не type="button",
// вне формы (SPA-чаты) — по подписи: aria-label, title, id, класс, текст.
// «отправ» покрывает отправить/отправка; «send» — send/resend;
// «послат» — послать; submit/субмит — латиница и транслит.
const SEND_HINT = /отправ|send|послат|submit|субмит/i;

function isSendButton(btn) {
	if (btn.closest('form')) return btn.getAttribute('type') !== 'button';
	const parts = ['aria-label', 'title', 'id', 'data-testid']
		.map(a => btn.getAttribute(a) || '').join(' ')
		+ ' ' + (btn.className || '') + ' ' + btn.textContent;
	return SEND_HINT.test(parts);
}

function collectMatches(scope) {
	const list = [...scope.querySelectorAll(CE_SELECTOR)]
		.filter(el => isEditable(el) && !(settings.skipAuth && isAuthField(el)));
	let all = [];
	list.forEach(f => all = all.concat(findGuard(getText(f), settings)));
	return { list, matches: all };
}

function onKey(e) {
	if (pass.key) { pass.key = false; return; }
	if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
	// Enter во время IME-композиции подтверждает ввод (китайский, японский,
	// корейский и некоторые раскладки), а не отправляет сообщение — не перехватываем
	if (e.isComposing || e.keyCode === 229) return;
	const f = e.target;
	if (!isEditable(f) || (settings.skipAuth && isAuthField(f))) return;
	// В textarea внутри формы Enter нативно вставляет перенос строки, а не
	// отправляет форму — перехватывать не нужно, иначе нельзя сделать перевод
	// строки, пока в поле есть находки. textarea без формы (SPA-чаты) — перехватываем.
	if (f.tagName === 'TEXTAREA' && f.closest('form')) return;
	if (!settings || settings.mode === 'off') return;
	// сайт в исключениях: ведём себя как выключенное расширение
	if (isSiteExcluded(settings)) return;
	const matches = findGuard(getText(f), settings);
	if (!matches.length) return;
	if (settings.mode === 'auto') { applyTo(f, matches); return; }
	e.preventDefault(); e.stopPropagation();
	showBar(
		() => applyTo(f, findGuard(getText(f), settings)),
		() => {
			pass.key = pass.submit = pass.click = true;
			f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
			const form = f.closest('form');
			if (form) form.requestSubmit(); // синтетический keydown не отправляет форму сам — делаем это явно
			pass.key = pass.submit = pass.click = false;
		},
		matches
	);
}

function onSubmit(e) {
	if (pass.submit) { pass.submit = false; return; }
	if (!settings || settings.mode === 'off') return;
	if (isSiteExcluded(settings)) return;
	const { list, matches } = collectMatches(e.target);
	if (!matches.length) return;
	const submitter = e.submitter || null;
	if (settings.mode === 'auto') { list.forEach(f => applyTo(f, findGuard(getText(f), settings))); return; }
	e.preventDefault(); e.stopPropagation();
	const form = e.target;
	showBar(
		() => list.forEach(f => applyTo(f, findGuard(getText(f), settings))),
		() => { pass.submit = true; if (submitter) { pass.click = true; submitter.click(); } else form.requestSubmit(); pass.submit = pass.click = false; },
		matches
	);
}

function onClick(e) {
	const target = e.target instanceof Element ? e.target : null;
	if (target && target.closest('.ghi-bar')) return; // клики по нашей плашке не перехватываем
	if (pass.click) { pass.click = false; return; }
	if (!settings || settings.mode === 'off') return;
	if (isSiteExcluded(settings)) return;
	if (!target) return;
	const btn = target.closest('button, input[type="submit"]');
	if (!btn || !isSendButton(btn)) return;
	const form = btn.closest('form');
	let list, matches;
	if (form) {
		({ list, matches } = collectMatches(form));
	} else {
		// Чат без формы: проверяем последнее активное поле ввода
		const f = lastField && lastField.isConnected && isEditable(lastField)
			&& !(settings.skipAuth && isAuthField(lastField)) ? lastField : null;
		if (!f) return;
		list = [f];
		matches = findGuard(getText(f), settings);
	}
	if (!matches.length) return;
	if (settings.mode === 'auto') { list.forEach(f => applyTo(f, findGuard(getText(f), settings))); return; }
	e.preventDefault(); e.stopPropagation();
	showBar(
		() => list.forEach(f => applyTo(f, findGuard(getText(f), settings))),
		() => {
			pass.key = pass.submit = pass.click = true;
			if (form) {
				form.requestSubmit();
			} else {
				btn.click(); // синтетический клик будит обработчики сайта — они-то и отправляют
			}
			pass.key = pass.submit = pass.click = false;
		},
		matches
	);
}

// ---------- Плашка-предупреждение ----------

function makeBar(html, buttons, cls) {
	hideBar();
	const bar = document.createElement('div');
	bar.className = 'ghi-bar' + (cls ? ' ' + cls : '');
	const span = document.createElement('span');
	span.innerHTML = html;
	bar.append(span);
	for (const [label, cls2, fn] of buttons) {
		const b = document.createElement('button');
		b.textContent = label;
		if (cls2) b.className = cls2;
		b.onclick = fn;
		bar.append(b);
	}
	document.documentElement.appendChild(bar);
	activeBar = bar;
	document.addEventListener('keydown', barEsc, true);
}

// Общее описание находок для showBar и runCheck
function describeMatches(matches) {
	const byType = {};
	matches.forEach(m => byType[m.type] = (byType[m.type] || 0) + 1);
	return Object.entries(byType)
		.map(([t, n]) => t === 'custom' ? 'правила (' + n + ')' : CATS[t].label + ' (' + n + ')')
		.join(', ');
}

function showBar(applyFn, sendFn, matches) {
	makeBar('<b>Найдены персональные данные:</b> ' + esc(describeMatches(matches)), [
		['Заменить и отправить', 'ghi-primary', () => { applyFn(); hideBar(); sendFn(); }],
		['Отправить как есть', '', () => { hideBar(); sendFn(); }],
		['Отмена', '', hideBar]
	], 'ghi-warn');
}

function barEsc(e) { if (e.key === 'Escape' && activeBar) { e.preventDefault(); hideBar(); } }

function hideBar() {
	if (activeBar) { activeBar.remove(); activeBar = null; document.removeEventListener('keydown', barEsc, true); }
}

// ---------- Проверка по правой кнопке и запросы попапа ----------

browser.runtime.onMessage.addListener((msg) => {
	if (msg && msg.type === 'check') {
		let f = null;
		if (msg.targetElementId !== undefined && browser.menus.getTargetElement) {
			try { f = browser.menus.getTargetElement(msg.targetElementId); } catch (e) { }
		}
		if (!isEditable(f)) f = document.activeElement;
		runCheck(f);
	}
	// попап спрашивает, какой сайт открыт, — для кнопки «не проверять здесь»
	if (msg && msg.type === 'whoami') return Promise.resolve({ host: location.hostname });
});

function runCheck(f) {
	if (!isEditable(f)) {
		makeBar('Поставьте курсор в поле ввода и попробуйте снова.', [['Закрыть', '', hideBar]]);
		return;
	}
	// пользователь просил проверку явно — молчать было бы странно, объясняем
	if (settings.skipAuth && isAuthField(f)) {
		makeBar('Это поле авторизации — RU AI Guard его не проверяет (можно изменить в настройках).', [['Закрыть', '', hideBar]]);
		return;
	}
	if (isSiteExcluded(settings)) {
		makeBar('На этом сайте проверка отключена — уберите домен из списка исключений в настройках RU AI Guard.', [['Закрыть', '', hideBar]]);
		return;
	}
	if (!settings || settings.mode === 'off') {
		makeBar('RU AI Guard выключен — включите его в настройках расширения.', [['Закрыть', '', hideBar]]);
		return;
	}
	const matches = findGuard(getText(f), settings);
	if (!matches.length) {
		makeBar('<b>RU AI Guard:</b> персональные данные не найдены ✓', [['Закрыть', '', hideBar]], 'ghi-ok');
		return;
	}
	makeBar('<b>Найдены персональные данные:</b> ' + esc(describeMatches(matches)), [
		['Заменить', 'ghi-primary', () => { applyTo(f, findGuard(getText(f), settings)); hideBar(); }],
		['Закрыть', '', hideBar]
	], 'ghi-warn');
}
