(async () => {
	const ctx = await Shell.initAsync({ roles: ['manager'], active: 'tickets', crumbs: project => [project.name, ['Входящие', 'tickets.html'], 'Тикет'] });
	if (!ctx) return;

	const { $, esc, icon } = UI;
	const id = ctx.params.get('id');
	if (!id) {
		location.replace('tickets.html');
		return;
	}

	const meMemberId = ctx.member ? ctx.member.id : null;
	let currentTicket = null;
	let notice = null;

	const loadTicket = async () => {
		const res = await Api.tickets.getById(id);
		if (!res.ok || !res.data) return null;
		const t = Api.normalizeTicketDetails(res.data);
		if (t.projectId !== ctx.project.id) return null;
		currentTicket = t;
		return t;
	};

	const requestHtml = t => {
		const request = Workflow.openRequest(t);
		if (!request) return '';
		const assignee = t.assigneeName || 'Исполнитель';
		const past = Store.toLocalIso(new Date(request.requestedDueAt)) < Store.toLocalIso(new Date());
		const note = past ? '<div class="note">Дата, которую просил исполнитель, уже прошла: согласиться нельзя, выберите другой вариант.</div>' : '';
		return `<div class="lbl">Запрос на перенос срока</div>
			<p>${esc(assignee)} просит перенести срок с ${UI.fmtFull(t.dueAt).replace(' в ', ' ')} на ${UI.fmtFull(request.requestedDueAt).replace(' в ', ' ')}. Обоснование: ${esc(request.reason)}</p>${note}
			<div class="btns"><button class="btn btn-primary btn-sm" id="req-agree" type="button"${past ? ' disabled' : ''}>Согласиться</button><button class="btn btn-sm" id="req-refuse" type="button">Отказать</button><button class="btn btn-sm" type="button" data-open="modal-own-date">Предложить свою дату</button></div>`;
	};

	const render = () => {
		const t = currentTicket;
		if (!t) {
			location.replace('tickets.html');
			return;
		}
		const review = t.status === 'На рассмотрении';
		const editable = !['На проверке', 'Завершён'].includes(t.status);
		const takeable = review || t.status === 'В общем списке';
		const own = meMemberId && t.assigneeId === meMemberId && Workflow.WORK_STATUSES.includes(t.status);

		document.title = `${t.number} ${t.title} — Контур`;
		document.querySelector('.crumbs').innerHTML = `${esc(ctx.project.name)} / <a href="tickets.html">Входящие</a> / ${esc(t.number)}`;
		$('#t-title').textContent = t.title;
		$('#t-sub').textContent = `${t.number} · ${review ? 'Входящие / ' : ''}${t.status}`;

		$('#t-actions').innerHTML = [
			'<a class="btn" href="tickets.html">Отмена</a>',
			editable ? `<a class="btn" href="ticket-edit.html?id=${t.id}">${icon('pencil')}Изменить</a>` : '',
			review ? `<button class="btn" type="button" data-open="modal-delete-ticket">${icon('trash')}Удалить</button>` : '',
			takeable ? `<button class="btn btn-primary" id="take-work" type="button">${icon('play')}Взять ${esc(t.number)} в работу</button>` : '',
			own ? `<a class="btn btn-primary" href="dev-ticket.html?id=${t.id}">Открыть как исполнителю</a>` : '',
			review ? '<button class="btn btn-primary" type="button" data-open="modal-assign">Назначить разработчику</button>' : ''
		].join('');

		const banners = notice ? `<div class="banners">${TicketView.banner(notice.type, notice.title, notice.text)}</div>` : '';
		const holder = $('#manager-banners');
		if (holder) holder.innerHTML = banners;

		const request = $('#request');
		const html = requestHtml(t);
		request.classList.toggle('hidden', !html);
		request.innerHTML = html;

		TicketView.fill(t, ctx.project);
		$('#assign-lead').textContent = `${t.number} · ${t.title}`;
		$('#del-number').textContent = t.number;
	};

	const fillAssign = () => {
		const developers = (ctx.members || [])
			.filter(m => m.status === 'active' && m.role === 'developer')
			.map(m => ({
				member: m,
				openCount: (ctx.tickets || []).filter(tk => tk.assigneeId === m.id && tk.status !== 'Завершён').length
			}));
		$('#assign-list').innerHTML = developers.length
			? developers.map((d, i) => `<button class="pick${i === 0 ? ' selected' : ''}" type="button" data-member="${d.member.id}" data-name="${esc(d.member.name.split(' ')[0])}"><span class="avatar">${UI.initials(d.member.name)}</span><span><b>${esc(d.member.name)}</b><small>${d.openCount} ${UI.plural(d.openCount, ['тикет', 'тикета', 'тикетов'])} в работе</small></span><span class="radio">${icon('check')}</span></button>`).join('')
			: '<p class="comment-empty">В проекте нет разработчиков. Назначьте роль участникам или отправьте тикет в общий список.</p>';
		$('#assign-name').textContent = developers.length ? developers[0].member.name.split(' ')[0] : 'разработчика';
		$('#assign-confirm').disabled = !developers.length;
	};

	const fail = result => {
		UI.closeModals();
		notice = { type: 'error', title: result.error, text: '' };
		render();
		window.scrollTo({ top: 0, behavior: 'smooth' });
	};

	if (!await loadTicket()) {
		location.replace('tickets.html');
		return;
	}

	document.addEventListener('click', async e => {
		const pick = e.target.closest('#assign-list .pick');
		if (pick) {
			UI.$$('#assign-list .pick').forEach(p => p.classList.remove('selected'));
			pick.classList.add('selected');
			$('#assign-name').textContent = pick.dataset.name;
		} else if (e.target.closest('#req-agree')) {
			const req = Workflow.openRequest(currentTicket);
			if (!req) return;
			const result = await Workflow.decideMove(id, req.id, 'agree');
			if (!result.ok) fail(result);
			else {
				await loadTicket();
				notice = { type: 'success', title: 'Перенос срока согласован', text: 'Новый срок сохранён, исполнитель получил уведомление.' };
				render();
			}
		} else if (e.target.closest('#req-refuse')) {
			const req = Workflow.openRequest(currentTicket);
			if (!req) return;
			const result = await Workflow.decideMove(id, req.id, 'refuse');
			if (!result.ok) fail(result);
			else {
				await loadTicket();
				notice = { type: 'info', title: 'Запрос на перенос срока отклонён', text: 'Срок остался прежним, исполнитель получил уведомление.' };
				render();
			}
		} else if (e.target.closest('#take-work')) {
			const result = currentTicket.status === 'На рассмотрении'
				? await Workflow.managerTake(id)
				: await Workflow.takeInWork(id, currentTicket.status);
			if (!result.ok) fail(result);
			else {
				UI.flash('Вы взяли тикет в работу');
				location.href = `dev-ticket.html?id=${id}`;
			}
		}
	});

	$('#assign-confirm').addEventListener('click', async () => {
		const selected = $('#assign-list .pick.selected');
		if (!selected) return;
		const result = await Workflow.assign(id, selected.dataset.member);
		if (!result.ok) {
			fail(result);
			return;
		}
		UI.flash('Тикет назначен разработчику');
		location.href = 'tickets.html';
	});
	$('#assign-common').addEventListener('click', async () => {
		const result = await Workflow.sendToCommonList(id);
		if (!result.ok) {
			fail(result);
			return;
		}
		UI.flash('Тикет отправлен в общий список, разработчики получили уведомление');
		location.href = 'tickets.html';
	});
	$('#delete-confirm').addEventListener('click', async () => {
		const res = await Api.tickets.remove(id);
		if (!res.ok) {
			fail({ error: res.error || 'Удалить можно только тикет «На рассмотрении»' });
			return;
		}
		UI.flash('Тикет удалён, автор получил уведомление');
		location.href = 'tickets.html';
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

	const ownDate = $('#own-date');
	const ownTime = $('#own-time');
	document.addEventListener('click', e => {
		if (!e.target.closest('[data-open="modal-own-date"]')) return;
		const request = Workflow.openRequest(currentTicket);
		if (!request) return;
		$('#own-lead').textContent = `Исполнитель просил ${UI.fmtFull(request.requestedDueAt).replace(' в ', ' ')}. Укажите свой срок — он сразу станет сроком тикета.`;
		const requestedIso = Store.toLocalIso(new Date(request.requestedDueAt));
		const nowIso = Store.toLocalIso(new Date());
		const base = requestedIso < nowIso ? nowIso : requestedIso;
		ownDate.value = base.slice(0, 10);
		ownTime.value = base.slice(11, 16);
		UI.setFieldError($('#own-date-field'), '');
		UI.setFieldError($('#own-time-field'), '');
	});
	$('#own-submit').addEventListener('click', async () => {
		const request = Workflow.openRequest(currentTicket);
		if (!request) return;
		const result = await Workflow.decideMove(id, request.id, 'custom', {
			date: ownDate.value,
			time: ownTime.value,
			startAt: Store.toLocalIso(new Date(currentTicket.startAt))
		});
		if (!result.ok) {
			if (result.errors) {
				UI.setFieldError($('#own-date-field'), result.errors.date || '');
				UI.setFieldError($('#own-time-field'), result.errors.time || '');
			} else fail(result);
			return;
		}
		UI.closeModals();
		await loadTicket();
		notice = { type: 'success', title: 'Предложена своя дата', text: 'Она сразу стала сроком тикета, исполнитель получил уведомление.' };
		render();
	});
	[ownDate, ownTime].forEach(i => i.addEventListener('input', () => UI.setFieldError(i.closest('.field'), '')));

	render();
	fillAssign();
})();
