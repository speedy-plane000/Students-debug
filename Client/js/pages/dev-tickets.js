(async () => {
	const ctx = await Shell.initAsync({ roles: ['developer', 'manager'], active: 'tickets', crumbs: project => [project.name, 'Тикеты'] });
	if (!ctx) return;
	const { $, esc } = UI;
	const project = ctx.project;
	const myMemberId = ctx.member ? ctx.member.id : null;
	const allTickets = ctx.tickets || [];
	const MINE = ['Назначен', 'В работе', 'Приостановлен', 'На доработке', 'На проверке'];
	let list = ctx.params.get('list') === 'common' ? 'common' : 'mine';

	const sets = {
		mine: () => allTickets.filter(t => myMemberId && t.assigneeId === myMemberId && MINE.includes(t.status)),
		common: () => allTickets.filter(t => t.status === 'В общем списке')
	};

	$('#f-status').innerHTML = `<option value="">Все статусы</option>${MINE.map(s => `<option>${s}</option>`).join('')}`;

	const renderBanners = () => {
		const out = [];
		if (list === 'mine') {
			const assigned = sets.mine().find(t => t.status === 'Назначен');
			if (assigned) out.push(TicketView.banner('info', `Вам назначен тикет ${assigned.number}`, `${project.ownerName} назначил(а) вас исполнителем. Срок выполнения: ${UI.fmtFull(assigned.dueAt).replace(' в ', ', ')}.`));
			const returned = sets.mine().find(t => t.status === 'На доработке');
			if (returned) out.push(TicketView.banner('error', `Тикет ${returned.number} возвращён на доработку`, 'Откройте карточку тикета, чтобы посмотреть комментарий тестировщика.'));
		} else {
			const newest = sets.common()[0];
			if (newest) out.push(TicketView.banner('info', `Новый тикет в общем списке — ${newest.number}`, `${newest.authorName} добавил(а) тикет «${newest.title}». Исполнитель пока не назначен.`));
		}
		$('#banners').innerHTML = out.join('');
	};

	const renderHead = () => {
		$('#list-title').textContent = list === 'mine' ? 'Мои тикеты' : 'Общий список';
		$('#list-sub').textContent = list === 'mine' ? `${project.name} · ${ctx.user.name} · Личная очередь` : `${project.name} · Свободные тикеты, которые можно взять в работу`;
		const link = $('#switch-list');
		link.textContent = list === 'mine' ? 'Общий список' : 'Личный список';
		link.href = list === 'mine' ? 'dev-tickets.html?list=common' : 'dev-tickets.html';
		$('#f-status').classList.toggle('hidden', list === 'common');
		document.title = `${list === 'mine' ? 'Мои тикеты' : 'Общий список'} — Контур`;
	};

	const renderTabs = () => {
		$('#ticket-tabs').innerHTML = `<a href="#" data-list="mine"${list === 'mine' ? ' class="active"' : ''}>Мои тикеты · ${sets.mine().length}</a><a href="#" data-list="common"${list === 'common' ? ' class="active"' : ''}>Общий список · ${sets.common().length}</a>`;
	};

	const renderRows = () => {
		const base = sets[list]();
		const query = $('#q').value.trim().toLowerCase();
		const status = list === 'mine' ? $('#f-status').value : '';
		const priority = $('#f-priority').value;
		const rows = base.filter(t => (!query || t.number.toLowerCase().includes(query) || t.title.toLowerCase().includes(query)) && (!status || t.status === status) && (!priority || t.priority === priority));
		$('#rows').innerHTML = rows.length
			? rows.map(t => `<a class="t-row" href="dev-ticket.html?id=${t.id}"><div><span class="id">${esc(t.number)}</span><span class="name">${esc(t.title)}</span></div><div>${UI.statusChip(t.status)}</div><div class="${UI.priorityClass(t.priority)}">${esc(t.priority)}</div><div>${t.assigneeName ? esc(t.assigneeName) : 'Не назначен'}</div><div class="muted">${UI.fmtDue(t.dueAt)}</div></a>`).join('')
			: `<div class="empty" style="border:0">${base.length ? '<b>Ничего не найдено</b>Измените условия поиска или фильтры.' : list === 'mine' ? '<b>Назначенных тикетов нет</b>Возьмите свободный тикет из общего списка.' : '<b>Свободных тикетов нет</b>Здесь появятся тикеты, которые руководитель отправит в общий список.'}</div>`;
		$('#shown').textContent = `Показано ${rows.length} из ${base.length} ${UI.plural(base.length, ['тикета', 'тикетов', 'тикетов'])}`;
	};

	const render = () => {
		renderHead();
		renderBanners();
		renderTabs();
		renderRows();
	};

	$('#ticket-tabs').addEventListener('click', e => {
		const link = e.target.closest('[data-list]');
		if (!link) return;
		e.preventDefault();
		list = link.dataset.list;
		history.replaceState(null, '', list === 'common' ? 'dev-tickets.html?list=common' : 'dev-tickets.html');
		render();
	});
	$('#switch-list').addEventListener('click', e => {
		e.preventDefault();
		list = list === 'mine' ? 'common' : 'mine';
		history.replaceState(null, '', list === 'common' ? 'dev-tickets.html?list=common' : 'dev-tickets.html');
		render();
	});
	['#q', '#f-status', '#f-priority'].forEach(id => $(id).addEventListener('input', renderRows));

	render();
})();
