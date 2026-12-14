'use strict';

// Список допустимых режимов. Используется в normalize ниже и подключается
// из js/options.js (там объявлен одноимённый дубль — менять синхронно).
// js/popup.js не подключает этот файл, поэтому держит свой экземпляр
// с комментарием-маячком.
const MODES = ['warn', 'auto', 'off'];

const DEFAULTS = {
	mode: 'warn', // warn | auto | off
	ipPrivate: false, // проверять и приватные IP (10.x, 192.168.x и т. п.)
	nameCase: false, // точное совпадение регистра имён; по умолчанию «иван», «Иван» и «ИВАН» находятся одинаково
	cats: { name: true, phone: true, email: true, card: true, address: true, key: true, ip: true, nameOnly: false },
	custom: [] // { find, replace, regex }
};

// Границы слова: \b в JS не считает кириллицу «словесным» символом,
// поэтому свои ограничители через lookaround.
// Должны быть объявлены до CATS — они используются в его регулярях.
const WSTART = '(?<![A-Za-zА-ЯЁа-яё0-9_])';
const WEND = '(?![A-Za-zА-ЯЁа-яё0-9_])';

const CATS = {
	phone: {
		label: 'телефоны', mask: 'ТЕЛЕФОН',
		// WSTART не даёт «съедать» 8 из середины длинной числовой
		// последовательности (строковые константы не вставить в литерал,
		// поэтому RegExp-конструктор)
		re: new RegExp(WSTART + '(?:\\+7|8)[\\s(]*\\d{3}\\)?[\\s-]?\\d{3}[\\s-]?\\d{2}[\\s-]?\\d{2}\\b', 'g')
	},
	email: {
		label: 'email', mask: 'EMAIL',
		re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g
	},
	card: {
		label: 'номера карт', mask: 'КАРТА', luhn: true,
		re: /\b(?:\d[ -]?){15}\d\b/g
	},
	key: {
		label: 'API-ключи и токены', mask: 'КЛЮЧ',
		re: /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|AKIA[0-9A-Z]{16}|gsk_[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g
	},
	ip: {
		label: 'IP-адреса', mask: 'IP',
		re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
		skipPrivate: true
	},
	address: {
		label: 'адреса', mask: 'АДРЕС',
		re: new RegExp(
			WSTART + '(?:ул\\.|ул|улица|проспект|пр-т|пр-кт|пр\\.|шоссе|переулок|пер\\.)\\s*[^,;\\n]{1,40}',
			'gi'
		)
	}
};

// Популярные русские фамилии и имена — эвристика для имён
const SURNAMES = [
	'Иванов', 'Смирнов', 'Кузнецов', 'Попов', 'Васильев', 'Петров', 'Соколов', 'Михайлов',
	'Новиков', 'Фёдоров', 'Морозов', 'Волков', 'Алексеев', 'Лебедев', 'Семёнов', 'Егоров',
	'Павлов', 'Козлов', 'Степанов', 'Николаев', 'Орлов', 'Андреев', 'Макаров', 'Никитин',
	'Захаров', 'Зайцев', 'Соловьёв', 'Борисов', 'Яковлев', 'Григорьев', 'Романов', 'Воробьёв',
	'Сергеев', 'Кулешов', 'Тарасов', 'Белов', 'Комаров', 'Медведев', 'Ершов', 'Гусев', 'Титов',
	'Крылов', 'Максимов', 'Ситников', 'Сорокин', 'Давыдов', 'Абрамов', 'Лазарев', 'Мельников',
	'Куликов', 'Осипов', 'Мартынов', 'Маслов', 'Виноградов', 'Фролов', 'Жуков', 'Денисов',
	'Калинин', 'Панов', 'Ильин', 'Богданов', 'Киселёв', 'Дмитриев', 'Тихонов', 'Афанасьев',
	'Тимофеев', 'Трофимов', 'Комиссаров'
].join('|');

const FIRST_NAMES = [
	'Александр', 'Сергей', 'Андрей', 'Дмитрий', 'Алексей', 'Максим', 'Иван', 'Артём', 'Михаил', 'Никита',
	'Кирилл', 'Егор', 'Роман', 'Данил', 'Денис', 'Павел', 'Владимир', 'Антон', 'Николай', 'Евгений',
	'Илья', 'Владислав', 'Тимофей', 'Виктор', 'Артур', 'Вадим', 'Степан', 'Юрий', 'Олег', 'Георгий',
	'Константин', 'Григорий', 'Фёдор', 'Леонид', 'Богдан', 'Марк', 'Валентин', 'Вячеслав', 'Руслан', 'Эдуард',
	'Анна', 'Мария', 'Елена', 'Ольга', 'Наталья', 'Ирина', 'Татьяна', 'Светлана', 'Юлия', 'Екатерина',
	'Анастасия', 'Дарья', 'Марина', 'Виктория', 'Ксения', 'Людмила', 'Полина', 'Валерия', 'Алина', 'Оксана',
	'Вера', 'Надежда', 'Любовь', 'Алла', 'Галина', 'Лариса', 'Инна', 'Инга', 'Валентина', 'Кристина',
	'София', 'Вероника', 'Олеся', 'Регина', 'Зоя', 'Лидия', 'Маргарита', 'Нина', 'Раиса', 'Клавдия'
].join('|');

// Отчество: суффиксы ловятся без списка, WEND отсекает «сватовну» и прочие слова,
// где набор букв совпадает, но это не отчество
const PATRO = '[А-ЯЁ][а-яё]+(?:ович|евич|овна|евна|ична|инична)' + WEND;

// Регулярки имён зависят от настройки «Учитывать регистр»: без неё — флаг i
// («иван», «Иван» и «ИВАН» находятся одинаково). Компилируются лениво
// и кешируются по флагу, чтобы не собираться заново на каждый вызов findGuard.
const NAME_RE_CACHE = {};

function getNameRegexes(nameCaseSensitive) {
	const flags = nameCaseSensitive ? 'g' : 'gi';
	if (!NAME_RE_CACHE[flags]) {
		NAME_RE_CACHE[flags] = {
			name: [
				// Фамилия Имя [Отчество]: «Смирнов Алексей», «Иванова Анна Сергеевна»
				new RegExp(WSTART + '(?:' + SURNAMES + ')[а-яё]?\\s+[А-ЯЁ][а-яё]+(?:\\s+' + PATRO + ')?', flags),
				// Имя Отчество [Фамилия]: «Иван Петрович», «Анна Викторовна Соколова»
				new RegExp(WSTART + '(?:' + FIRST_NAMES + ')\\s+' + PATRO + '(?:\\s+(?:' + SURNAMES + ')[а-яё]?)?', flags),
				// Отчество само по себе: «передайте Ольге Викторовне»
				new RegExp(WSTART + PATRO, flags),
				// Имя Фамилия: «Анна Смирнова»
				new RegExp(WSTART + '(?:' + FIRST_NAMES + ')\\s+(?:' + SURNAMES + ')[а-яё]?' + WEND, flags)
			],
			nameOnly: [
				// Только именительный падеж: ловим то, что в словаре, целиком.
				// WSTART/WEND отсекают «Константином» и «константный»
				new RegExp(WSTART + '(?:' + FIRST_NAMES + ')' + WEND, flags)
			]
		};
	}
	return NAME_RE_CACHE[flags];
}

// Одиночные имена без ФИО: «Константин, вы получили посылку».
// По умолчанию выключена — слишком много ложных срабатываний на живом чате
CATS.name = {
	label: 'имена', mask: 'ИМЯ',
	getRegexes: s => getNameRegexes(s.nameCase === true).name
};

CATS.nameOnly = {
	label: 'имена без ФИО', mask: 'ИМЯ',
	getRegexes: s => getNameRegexes(s.nameCase === true).nameOnly
};

function luhn(s) {
	let sum = 0, alt = false;
	for (let i = s.length - 1; i >= 0; i--) {
		let d = +s[i];
		if (alt) { d *= 2; if (d > 9) d -= 9; }
		sum += d; alt = !alt;
	}
	return sum % 10 === 0;
}

// Приватные и служебные IP обычно не секрет — не подсвечиваем их
function isPrivateIP(ip) {
	const p = ip.split('.').map(Number);
	if (p[0] === 10 || p[0] === 127 || p[0] === 0) return true;
	if (p[0] === 192 && p[1] === 168) return true;
	if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
	if (p[0] === 169 && p[1] === 254) return true; // link-local
	return false;
}

function findGuard(text, settings) {
	if (!settings) return [];
	const out = [];
	for (const id in CATS) {
		if (!settings.cats[id]) continue;
		const c = CATS[id];
		const list = c.re ? [c.re] : (c.getRegexes ? c.getRegexes(settings) : []);
		for (const re of list) {
			re.lastIndex = 0;
			let m;
			while ((m = re.exec(text))) {
				if (m[0].length === 0) { re.lastIndex++; continue; }
				if (c.luhn && !luhn(m[0].replace(/\D/g, ''))) continue;
				if (c.skipPrivate && isPrivateIP(m[0]) && !settings.ipPrivate) continue;
				out.push({ start: m.index, end: m.index + m[0].length, type: id, text: m[0] });
			}
		}
	}
	// Свои правила: и литеральные, и регекспы ищутся без учёта регистра —
	// иначе одна и та же запись «найти» ведёт себя по-разному в зависимости от галочки
	for (const rule of settings.custom) {
		if (!rule || !rule.find) continue;
		let re = null;
		if (rule.regex) { try { re = new RegExp(rule.find, 'gi'); } catch (e) { continue; } }
		if (re) {
			re.lastIndex = 0;
			let m;
			while ((m = re.exec(text))) {
				if (m[0].length === 0) { re.lastIndex++; continue; }
				out.push({ start: m.index, end: m.index + m[0].length, type: 'custom', text: m[0], repl: rule.replace || '***' });
			}
		} else {
			const t = text.toLowerCase(), f = rule.find.toLowerCase();
			let i = 0;
			while ((i = t.indexOf(f, i)) !== -1) {
				out.push({ start: i, end: i + f.length, type: 'custom', text: text.slice(i, i + f.length), repl: rule.replace || '***' });
				i += f.length;
			}
		}
	}
	// Убираем пересечения: раньше начинается — важнее; при равенстве — длиннее
	const prio = { custom: 0, key: 1, card: 2, phone: 3, email: 4, ip: 5, address: 6, name: 7, nameOnly: 8 };
	out.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start) || prio[a.type] - prio[b.type]);
	const kept = []; let lastEnd = -1;
	for (const m of out) if (m.start >= lastEnd) { kept.push(m); lastEnd = m.end; }
	return kept;
}

function buildMasked(text, matches) {
	let out = '', pos = 0; const counters = {};
	for (const m of matches) {
		out += text.slice(pos, m.start);
		if (m.type === 'custom') out += m.repl;
		else { counters[m.type] = (counters[m.type] || 0) + 1; out += '[' + CATS[m.type].mask + '_' + counters[m.type] + ']'; }
		pos = m.end;
	}
	return out + text.slice(pos);
}

// Единственная нормализация настроек на весь проект: очищает значения из
// storage до допустимых. Валидация mode и nameCase здесь, а не в UI-файлах,
// чтобы сломанное значение не протекло в форму или логику.
function normalize(s) {
	s = Object.assign({}, DEFAULTS, s || {});
	if (!MODES.includes(s.mode)) s.mode = DEFAULTS.mode;
	if (typeof s.nameCase !== 'boolean') s.nameCase = DEFAULTS.nameCase;
	s.cats = Object.assign({}, DEFAULTS.cats, (s && s.cats) || {});
	s.custom = Array.isArray(s.custom) ? s.custom : [];
	return s;
}

function esc(s) {
	return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
