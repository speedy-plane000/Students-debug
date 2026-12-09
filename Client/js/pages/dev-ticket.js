(async () => {
	const ctx = await Shell.initAsync({ roles: ['developer', 'manager'], active: 'tickets', crumbs: project => [project.name, ['Мои тикеты', 'dev-tickets.html'], 'Тикет'] });
	if (!ctx) return;

	const { $, esc, icon } = UI;
	const id = ctx.params.get('id');
	if (!id) {
		location.replace('dev-tickets.html');
		return;
	}

	const meMemberId = ctx.member ? ctx.member.id : null;
	let currentTicket = null;
	let notice = null;
	let linkCount = 1;

	const loadTicket = async () => {
		const res = await Api.tickets.getById(id);
		if (!res.ok || !res.data) return null;
		const t = Api.normalizeTicketDetails(res.data);
		if (t.projectId !== ctx.project.id) return null;
		currentTicket = t;
		return t;
	};

	const state = t => {
		const own = Boolean(meMemberId && t.assigneeId === meMemberId);
		const request = Workflow.openRequest(t);
		const attempts = Workflow.attempts(t);
		return {
			own,
			request,
			attempts,
			free: t.status === 'В общем списке',
			canTake: t.status === 'В общем списке' || (own && ['Назначен', 'Приостановлен', 'На доработке'].includes(t.status)),
			working: own && t.status === 'В работе',
			canMove: own && Workflow.WORK_STATUSES.includes(t.status)
		};
	};

	const render = () => {
		const t = currentTicket;
		if (!t) {
			location.replace('dev-tickets.html');
			return;
		}
		const s = state(t);
		const back = t.status === 'В общем списке' ? 'dev-tickets.html?list=common' : 'dev-tickets.html';
		document.title = `${t.number} ${t.title} — Контур`;
		document.querySelector('.crumbs').innerHTML = `${esc(ctx.project.name)} / <a href="${back}">${t.status === 'В общем списке' ? 'Общий список' : 'Мои тикеты'}</a> / ${esc(t.number)}`;
		$('#t-title').textContent = t.title;
		const assignee = t.assigneeId ? (s.own ? 'вы' : t.assigneeName) : 'не назначен';
		$('#t-sub').textContent = `${t.number} · ${t.status} · Исполнитель: ${assignee}`;

		const moveButton = s.canMove ? `<button class="btn" id="move-open" type="button"${s.request || s.attempts.left === 0 ? ' disabled' : ''}>Перенести срок</button>` : '';
		const leadLink = ctx.role === 'manager' ? `<a class="btn" href="ticket.html?id=${t.id}">Режим руководителя</a>` : '';
		const pauseIcon = '<svg class="i" viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg>';
		let actions;
		if (s.working) {
			actions = [`<button class="btn" id="pause" type="button">${pauseIcon}Приостановить</button>`, `<button class="btn btn-primary" id="finish-open" type="button">${icon('check')}Завершить работу</button>`, moveButton, leadLink];
		} else if (s.canTake) {
			actions = [`<a class="btn" href="${back}">Назад</a>`, `<button class="btn btn-primary" id="take" type="button">${icon('play')}Взять в работу</button>`, moveButton, leadLink];
		} else {
			actions = [`<a class="btn" href="${back}">Назад</a>`, moveButton, leadLink];
		}
		$('#t-actions').innerHTML = actions.join('');

		const banners = [];
		if (notice) banners.push(TicketView.banner(notice.type, notice.title, notice.text));
		if (t.status === 'На доработке' && t.returnReason) banners.push(TicketView.banner('error', 'Тикет возвращён на доработку', `${t.returnReason.authorName}: «${t.returnReason.text}»`));
		if (s.request) banners.push(TicketView.banner('info', 'Запрос на перенос срока ожидает решения руководителя', `Вы просили срок ${UI.fmtFull(s.request.requestedDueAt)}. Новый запрос создать нельзя, пока руководитель не ответит.`));
		$('#banners').innerHTML = banners.join('');

		TicketView.fill(t, ctx.project, { canAttach: s.own && !['На проверке', 'Завершён'].includes(t.status) });
		bindAttach(t);
	};

	const bindAttach = t => {
		const button = $('#attach-btn');
		if (!button) return;
		const input = $('#attach-input');
		button.addEventListener('click', () => input.click());
		input.addEventListener('change', async () => {
			const accepted = [];
			const problems = [];
			Array.from(input.files).forEach(file => {
				const message = Store.validateFile(file);
				if (message) problems.push({ name: file.name, message });
				else accepted.push(file);
			});
			input.value = '';
			let result = { ok: true };
			if (accepted.length) {
				result = await Workflow.attachFiles(t.id, accepted);
				if (result.ok) await loadTicket();
			}
			render();
			const box = $('#attach-errors');
			const lines = problems.map(p => ({ name: p.name, message: p.message }));
			if (!result.ok) lines.push({ name: 'Файлы', message: result.error });
			box.innerHTML = lines.map(p => `<div class="alert alert-error file-error">${icon('alert')}<div><b>${esc(p.name)} — файл не загружен</b>${esc(p.message)}</div></div>`).join('');
			if (accepted.length && result.ok) UI.toast('Файлы прикреплены');
		});
	};

	const takeAction = async () => {
		const result = await Workflow.takeInWork(id, currentTicket.status);
		if (result.ok) {
			await loadTicket();
			notice = { type: 'success', title: 'Вы взяли тикет в работу', text: 'Статус изменён на «В работе». Руководитель видит, что вы начали исправление.' };
		} else {
			notice = { type: 'error', title: result.error, text: '' };
		}
		render();
		window.scrollTo({ top: 0, behavior: 'smooth' });
	};

	if (!await loadTicket()) {
		location.replace('dev-tickets.html');
		return;
	}

	document.addEventListener('click', async e => {
		if (e.target.closest('#take')) await takeAction();
		else if (e.target.closest('#pause')) {
			const result = await Workflow.pause(id);
			if (result.ok) await loadTicket();
			notice = result.ok ? { type: 'info', title: 'Работа приостановлена', text: 'Вернуться к тикету можно кнопкой «Взять в работу».' } : { type: 'error', title: result.error, text: '' };
			render();
		} else if (e.target.closest('#finish-open')) openFinish();
		else if (e.target.closest('#move-open')) openMove();
	});

	const linkInputs = () => UI.$$('#fin-links .field');
	const addLink = () => {
		const index = linkCount;
		linkCount += 1;
		$('#fin-links').insertAdjacentHTML('beforeend', `<div class="field" data-link="${index}"><input class="input" placeholder="https://github.com/…/commit/…" aria-label="Ссылка на коммит или MR" autocomplete="off"><div class="field-error">Заполните поле</div></div>`);
	};
	const openFinish = () => {
		const t = currentTicket;
		linkCount = 1;
		$('#fin-links').innerHTML = '';
		addLink();
		$('#fin-result').value = '';
		$('#fin-version').value = '';
		UI.clearFieldErrors($('#modal-finish'));
		$('#fin-lead').textContent = `Работа над ${t.number} будет завершена. Тикет перейдёт на проверку. Автор тикета — ${t.authorName}.`;
		$('#fin-notice').textContent = `${t.authorName.split(' ')[0]} получит уведомление, а проверить исправление сможет любой тестировщик проекта: принять или вернуть на доработку.`;
		UI.openModal('modal-finish');
	};
	$('#fin-add-link').addEventListener('click', addLink);
	document.addEventListener('input', e => {
		const field = e.target.closest('#modal-finish .field, #modal-move .field');
		if (field) UI.setFieldError(field, '');
	});
	$('#fin-submit').addEventListener('click', async () => {
		const links = linkInputs().map(f => $('input', f).value);
		const result = await Workflow.submitFix(id, { result: $('#fin-result').value, links, version: $('#fin-version').value });
		if (!result.ok) {
			if (!result.errors) {
				UI.closeModals();
				notice = { type: 'error', title: result.error, text: '' };
				render();
				return;
			}
			UI.setFieldError($('#fin-result-field'), result.errors.result || '');
			UI.setFieldError($('#fin-version-field'), result.errors.version || '');
			linkInputs().forEach((f, i) => UI.setFieldError(f, result.errors.links && result.errors.links.includes(i) ? 'Заполните поле' : ''));
			return;
		}
		UI.flash('Исправление отправлено на проверку');
		location.href = 'dev-tickets.html';
	});

	const openMove = () => {
		const t = currentTicket;
		const info = Workflow.attempts(t);
		const dueLocal = Store.toLocalIso(new Date(t.dueAt));
		UI.clearFieldErrors($('#modal-move'));
		$('#move-lead').textContent = `Измените срок выполнения тикета ${t.number} и укажите обоснование переноса.`;
		$('#move-date').value = dueLocal.slice(0, 10);
		$('#move-time').value = dueLocal.slice(11, 16);
		$('#move-reason').value = '';
		$('#move-attempts').textContent = `Осталось попыток переноса: ${info.left} из ${Workflow.MAX_REQUESTS}.`;
		UI.openModal('modal-move');
	};
	$('#move-submit').addEventListener('click', async () => {
		const result = await Workflow.requestMove(id, {
			date: $('#move-date').value,
			time: $('#move-time').value,
			reason: $('#move-reason').value,
			startAt: Store.toLocalIso(new Date(currentTicket.startAt))
		});
		if (!result.ok) {
			if (!result.errors) {
				UI.closeModals();
				notice = { type: 'error', title: result.error, text: '' };
				render();
				return;
			}
			UI.setFieldError($('#move-date-field'), result.errors.date || '');
			UI.setFieldError($('#move-time-field'), result.errors.time || '');
			UI.setFieldError($('#move-reason-field'), result.errors.reason || '');
			return;
		}
		UI.closeModals();
		await loadTicket();
		notice = { type: 'success', title: 'Запрос отправлен руководителю', text: 'Срок не изменится, пока руководитель не примет решение.' };
		render();
	});

	$('#comment-form').addEventListener('submit', async e => {
		e.preventDefault();
		const input = $('#comment-input');
		const text = input.value.trim();
		if (!text) return;
		const res = await Api.tickets.addComment(id, text);
		if (!res.ok) {
			UI.toast(res.error || 'Не удалось добавить комментарий');
			return;
		}
		input.value = '';
		await loadTicket();
		render();
	});

	render();
})();
