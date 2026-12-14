'use strict';

// Контекстное меню для полей ввода
browser.menus.remove('ai-guard-check').catch(() => { }).then(() =>
	browser.menus.create({
		id: 'ai-guard-check',
		title: 'Проверить RU AI Guard',
		icons: {
			'16': 'icons/icon-16.png',
			'32': 'icons/icon-32.png'
		},
		contexts: ['editable']
	})
);

// Цвет иконки на панели — по режиму.
// Синих -blue файлов нет: базовые icon-*.png и есть синие.
const MODE_ICON = {
	warn: '',     // базовые icon-16.png, icon-32.png, icon-48.png
	auto: 'green',
	off: 'gray'
};
const SIZES = [16, 32, 48];

function applyMode(mode) {
	const suffix = MODE_ICON[mode] !== undefined ? MODE_ICON[mode] : '';
	const path = {};
	for (const s of SIZES) path[s] = 'icons/icon-' + s + (suffix ? '-' + suffix : '') + '.png';
	browser.action.setIcon({ path });
}

function updateIcon() {
	browser.storage.local.get('mode').then(s => applyMode(s.mode));
}

updateIcon();
browser.storage.onChanged.addListener((changes, area) => {
	if (area === 'local' && changes.mode) applyMode(changes.mode.newValue);
});

browser.menus.onClicked.addListener((info, tab) => {
	if (info.menuItemId !== 'ai-guard-check' || !tab || tab.id < 0) return;
	browser.tabs.sendMessage(tab.id, {
		type: 'check',
		targetElementId: info.targetElementId
	}).catch(() => { }); // на служебных страницах контент-скрипта нет — молча игнорируем
});
