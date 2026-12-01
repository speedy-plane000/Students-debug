const ctx = Shell.init({ roles: ['manager'], active: 'tickets', crumbs: project => [project.name, ['Входящие', 'tickets.html'], 'Тикет'] });
const found = ctx ? Store.ticket(ctx.params.get('id')) : null;
if (ctx && (!found || found.projectId !== ctx.project.id)) location.replace('tickets.html');
else if (ctx) {
	const { $, esc, icon } = UI;
	const id = found.id;
	const me = ctx.user.id;
	let notice = null;

	const requestHtml = t => {
		const request = Workflow.openRequest(t);
		if (!request) return '';
		const assignee = t.assigneeId ? Store.user(t.assigneeId).name : 'Исполнитель';
		const past = request.requestedDueAt < Store.toLocalIso(new Date());
		const note = past ? '<div class="note">Дата, которую просил исполнитель, уже прошла: согласиться нельзя, выберите другой вариант.</div>' : '';
		return `<div class="lbl">Запрос на перенос срока</div>
			<p>${esc(assignee)} просит перенести срок с ${UI.fmtFull(t.dueAt).replace(' в ', ' ')} на ${UI.fmtFull(request.requestedDueAt).replace(' в ', ' ')}. Обоснование: ${esc(request.reason)}</p>${note}
			<div class="btns"><button class="btn btn-primary btn-sm" id="req-agree" type="button"${past ? ' disabled' : ''}>Согласиться</button><button class="btn btn-sm" id="req-refuse" type="button">Отказать</button><button class="btn btn-sm" type="button" data-open="modal-own-date">Предложить свою дату</button></div>`;
	};

	const render = () => {
		Store.reload();
		const t = Store.ticket(id);
		if (!t) {
			location.replace('tickets.html');
			return;
		}
		const review = t.status === 'На рассмотрении';
		const editable = !['На проверке', 'Завершён'].includes(t.status);
		const takeable = review || t.status === 'В общем списке';
		const own = t.assigneeId === me && Workflow.WORK_STATUSES.includes(t.status);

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
		const developers = Store.developers(ctx.project.id);
		$('#assign-list').innerHTML = developers.length
			? developers.map((d, i) => `<button class="pick${i === 0 ? ' selected' : ''}" type="button" data-user="${d.user.id}" data-name="${esc(d.user.name.split(' ')[0])}"><span class="avatar">${UI.initials(d.user.name)}</span><span><b>${esc(d.user.name)}</b><small>${d.openCount} ${UI.plural(d.openCount, ['тикет', 'тикета', 'тикетов'])} в работе</small></span><span class="radio">${icon('check')}</span></button>`).join('')
			: '<p class="comment-empty">В проекте нет разработчиков. Назначьте роль участникам или отправьте тикет в общий список.</p>';
		$('#assign-name').textContent = developers.length ? developers[0].user.name.split(' ')[0] : 'разработчика';
		$('#assign-confirm').disabled = !developers.length;
	};

	const fail = result => {
		UI.closeModals();
		notice = { type: 'error', title: result.error, text: '' };
		render();
		window.scrollTo({ top: 0, behavior: 'smooth' });
	};

	document.addEventListener('click', e => {
		const pick = e.target.closest('#assign-list .pick');
		if (pick) {
			UI.$$('#assign-list .pick').forEach(p => p.classList.remove('selected'));
			pick.classList.add('selected');
			$('#assign-name').textContent = pick.dataset.name;
		} else if (e.target.closest('#req-agree')) {
			const result = Workflow.decideMove(id, 'agree');
			if (!result.ok) fail(result);
			else {
				notice = { type: 'success', title: 'Перенос срока согласован', text: 'Новый срок сохранён, исполнитель получил уведомление.' };
				render();
			}
		} else if (e.target.closest('#req-refuse')) {
			const result = Workflow.decideMove(id, 'refuse');
			if (!result.ok) fail(result);
			else {
				notice = { type: 'info', title: 'Запрос на перенос срока отклонён', text: 'Срок остался прежним, исполнитель получил уведомление.' };
				render();
			}
		} else if (e.target.closest('#take-work')) {
			const t = Store.ticket(id);
			const result = t.status === 'На рассмотрении' ? Workflow.managerTake(id) : Workflow.takeInWork(id);
			if (!result.ok) fail(result);
			else {
				UI.flash('Вы взяли тикет в работу');
				location.href = `dev-ticket.html?id=${id}`;
			}
		}
	});

	$('#assign-confirm').addEventListener('click', () => {
		const selected = $('#assign-list .pick.selected');
		if (!selected) return;
		const result = Workflow.assign(id, selected.dataset.user);
		if (!result.ok) {
			fail(result);
			return;
		}
		UI.flash('Тикет назначен разработчику');
		location.href = 'tickets.html';
	});
	$('#assign-common').addEventListener('click', () => {
		const result = Workflow.sendToCommonList(id);
		if (!result.ok) {
			fail(result);
			return;
		}
		UI.flash('Тикет отправлен в общий список, разработчики получили уведомление');
		location.href = 'tickets.html';
	});
	$('#delete-confirm').addEventListener('click', () => {
		Store.reload();
		const result = Store.deleteTicket(id);
		if (!result.ok) {
			fail({ error: 'Удалить можно только тикет «На рассмотрении»' });
			return;
		}
		UI.flash('Тикет удалён, автор получил уведомление');
		location.href = 'tickets.html';
	});

	$('#comment-form').addEventListener('submit', e => {
		e.preventDefault();
		const input = $('#comment-input');
		if (!Store.addComment(id, input.value).ok) return;
		input.value = '';
		render();
	});

	const ownDate = $('#own-date');
	const ownTime = $('#own-time');
	document.addEventListener('click', e => {
		if (!e.target.closest('[data-open="modal-own-date"]')) return;
		const request = Workflow.openRequest(Store.ticket(id));
		if (!request) return;
		$('#own-lead').textContent = `Исполнитель просил ${UI.fmtFull(request.requestedDueAt).replace(' в ', ' ')}. Укажите свой срок — он сразу станет сроком тикета.`;
		const base = request.requestedDueAt < Store.toLocalIso(new Date()) ? Store.toLocalIso(new Date()) : request.requestedDueAt;
		ownDate.value = base.slice(0, 10);
		ownTime.value = base.slice(11, 16);
		UI.setFieldError($('#own-date-field'), '');
		UI.setFieldError($('#own-time-field'), '');
	});
	$('#own-submit').addEventListener('click', () => {
		const result = Workflow.decideMove(id, 'custom', { date: ownDate.value, time: ownTime.value });
		if (!result.ok) {
			if (result.errors) {
				UI.setFieldError($('#own-date-field'), result.errors.date || '');
				UI.setFieldError($('#own-time-field'), result.errors.time || '');
			} else fail(result);
			return;
		}
		UI.closeModals();
		notice = { type: 'success', title: 'Предложена своя дата', text: 'Она сразу стала сроком тикета, исполнитель получил уведомление.' };
		render();
	});
	[ownDate, ownTime].forEach(i => i.addEventListener('input', () => UI.setFieldError(i.closest('.field'), '')));

	render();
	fillAssign();
}
