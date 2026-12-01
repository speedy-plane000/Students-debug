const Workflow = (() => {
	const WORK_STATUSES = ['Назначен', 'В работе', 'Приостановлен', 'На доработке'];
	const MAX_REQUESTS = 2;
	const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
	const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

	const now = () => Store.toLocalIso(new Date());
	const fail = (error, extra = {}) => ({ ok: false, error, ...extra });

	const validDateTime = (date, time) => {
		if (!DATE_PATTERN.test(String(date || '')) || !TIME_PATTERN.test(String(time || ''))) return false;
		const parsed = new Date(`${date}T${time}`);
		return !Number.isNaN(parsed.getTime()) && Store.toLocalIso(parsed) === `${date}T${time}`;
	};

	const linkFor = (userId, projectId, ticketId, asAssignee = false) => {
		const member = Store.membership(projectId, userId);
		if (!member) return null;
		if (member.role === 'tester') return `tester-ticket.html?id=${ticketId}`;
		if (member.role === 'developer' || (member.role === 'manager' && asAssignee)) return `dev-ticket.html?id=${ticketId}`;
		if (member.role === 'manager') return `ticket.html?id=${ticketId}`;
		return null;
	};

	const context = (ticketId, roles) => {
		Store.reload();
		const ticket = Store.ticket(ticketId);
		if (!ticket) return { error: 'Тикет не найден' };
		const member = Store.membership(ticket.projectId);
		if (!member || member.status !== 'active' || !roles.includes(member.role)) return { error: 'Это действие недоступно для вашей роли' };
		return { ticket, project: Store.project(ticket.projectId), member, me: Store.currentUser() };
	};

	const finish = ctx => {
		Store.touch(ctx.project.id);
		Store.persist();
		return { ok: true };
	};

	const activeMembers = (projectId, role) => Store.db().members.filter(m => m.projectId === projectId && m.role === role && m.status === 'active');
	const openRequest = ticket => ticket.moveRequests.find(r => r.status === 'open') || null;
	const attempts = ticket => {
		const used = ticket.moveRequests.length;
		return { used, left: Math.max(0, MAX_REQUESTS - used), open: openRequest(ticket) };
	};
	const currentFix = ticket => ticket.fixes[ticket.fixes.length - 1] || null;

	const assign = (ticketId, userId) => {
		const ctx = context(ticketId, ['manager']);
		if (ctx.error) return fail(ctx.error);
		if (ctx.ticket.status !== 'На рассмотрении') return fail('Тикет уже обработан: его статус изменился');
		if (!activeMembers(ctx.project.id, 'developer').some(m => m.userId === userId)) return fail('Выбранный участник не является разработчиком проекта');
		ctx.ticket.assigneeId = userId;
		ctx.ticket.status = 'Назначен';
		Store.addHistory(ticketId, `Назначен исполнитель: ${Store.user(userId).name}`);
		Store.notify(userId, ctx.project.id, `Вам назначен тикет ${ctx.ticket.number}`, linkFor(userId, ctx.project.id, ticketId, true));
		return finish(ctx);
	};

	const sendToCommonList = ticketId => {
		const ctx = context(ticketId, ['manager']);
		if (ctx.error) return fail(ctx.error);
		if (ctx.ticket.status !== 'На рассмотрении') return fail('Тикет уже обработан: его статус изменился');
		ctx.ticket.assigneeId = null;
		ctx.ticket.status = 'В общем списке';
		Store.addHistory(ticketId, 'Тикет отправлен в общий список');
		activeMembers(ctx.project.id, 'developer').forEach(m => Store.notify(m.userId, ctx.project.id, `Новый свободный тикет ${ctx.ticket.number} в общем списке`, linkFor(m.userId, ctx.project.id, ticketId)));
		return finish(ctx);
	};

	const managerTake = ticketId => {
		const ctx = context(ticketId, ['manager']);
		if (ctx.error) return fail(ctx.error);
		if (ctx.ticket.status !== 'На рассмотрении') return fail('Тикет уже обработан: его статус изменился');
		ctx.ticket.assigneeId = ctx.me.id;
		ctx.ticket.status = 'В работе';
		Store.addHistory(ticketId, `Взят в работу: ${ctx.me.name}`);
		return finish(ctx);
	};

	const takeInWork = ticketId => {
		const ctx = context(ticketId, ['developer', 'manager']);
		if (ctx.error) return fail(ctx.error);
		const t = ctx.ticket;
		const own = t.assigneeId === ctx.me.id;
		if (t.status === 'В работе' && own) return fail('Тикет уже в работе у вас', { code: 'already' });
		const free = t.status === 'В общем списке';
		const ownWork = own && ['Назначен', 'Приостановлен', 'На доработке'].includes(t.status);
		if (!free && !ownWork) return fail('Тикет уже взял другой разработчик. Выберите другой тикет в общем списке.', { code: 'taken' });
		t.assigneeId = ctx.me.id;
		t.status = 'В работе';
		t.returnReason = null;
		Store.addHistory(ticketId, `Взят в работу: ${ctx.me.name}`);
		return finish(ctx);
	};

	const pause = ticketId => {
		const ctx = context(ticketId, ['developer', 'manager']);
		if (ctx.error) return fail(ctx.error);
		if (ctx.ticket.assigneeId !== ctx.me.id || ctx.ticket.status !== 'В работе') return fail('Приостановить можно только свой тикет, который в работе');
		ctx.ticket.status = 'Приостановлен';
		Store.addHistory(ticketId, 'Работа приостановлена');
		return finish(ctx);
	};

	const submitFix = (ticketId, data) => {
		const ctx = context(ticketId, ['developer', 'manager']);
		if (ctx.error) return fail(ctx.error);
		const t = ctx.ticket;
		if (t.assigneeId !== ctx.me.id || t.status !== 'В работе') return fail('Отправить на проверку можно только свой тикет, который в работе');
		const result = String(data.result || '').trim();
		const version = String(data.version || '').trim();
		const links = (data.links || []).map(l => String(l).trim());
		const errors = {};
		if (!result) errors.result = 'Заполните поле';
		if (!version) errors.version = 'Заполните поле';
		if (!links.some(Boolean)) errors.links = links.map((l, i) => i);
		if (Object.keys(errors).length) return fail('Заполните обязательные поля', { errors });
		t.fixes.push({ id: Store.uid('f'), authorId: ctx.me.id, createdAt: now(), result, links: links.filter(Boolean), version, decision: null, reviewComment: '' });
		t.status = 'На проверке';
		t.reviewerId = null;
		Store.addHistory(ticketId, `Исправление отправлено на проверку, версия ${version}`);
		Store.notify(t.authorId, ctx.project.id, `${ctx.me.name} отправил(а) исправление по тикету ${t.number} на проверку`, linkFor(t.authorId, ctx.project.id, ticketId));
		return finish(ctx);
	};

	const requestMove = (ticketId, data) => {
		const ctx = context(ticketId, ['developer', 'manager']);
		if (ctx.error) return fail(ctx.error);
		const t = ctx.ticket;
		if (t.assigneeId !== ctx.me.id || !WORK_STATUSES.includes(t.status)) return fail('Перенести срок может исполнитель, пока тикет у него');
		const info = attempts(t);
		if (info.open) return fail('Запрос уже ожидает решения руководителя');
		if (info.left === 0) return fail('Попытки переноса срока закончились');
		const errors = {};
		if (!validDateTime(data.date, '12:00')) errors.date = 'Укажите дату';
		if (!TIME_PATTERN.test(String(data.time || ''))) errors.time = 'Введите время от 00:00 до 23:59';
		if (!errors.date && !errors.time && `${data.date}T${data.time}` < now()) errors.date = 'Дата не может быть в прошлом';
		if (!String(data.reason || '').trim()) errors.reason = 'Укажите обоснование';
		if (Object.keys(errors).length) return fail('Проверьте поля', { errors });
		const request = { id: Store.uid('r'), requestedDueAt: `${data.date}T${data.time}`, reason: data.reason.trim(), status: 'open', createdAt: now(), decidedAt: null };
		t.moveRequests.push(request);
		Store.addHistory(ticketId, 'Запрошен перенос срока');
		activeMembers(ctx.project.id, 'manager').forEach(m => Store.notify(m.userId, ctx.project.id, `${ctx.me.name} просит перенести срок тикета ${t.number}`, linkFor(m.userId, ctx.project.id, ticketId)));
		return finish(ctx);
	};

	const decideMove = (ticketId, decision, custom = {}) => {
		const ctx = context(ticketId, ['manager']);
		if (ctx.error) return fail(ctx.error);
		const t = ctx.ticket;
		const request = openRequest(t);
		if (!request) return fail('Запрос уже обработан или отклонён автоматически');
		let text;
		if (decision === 'agree') {
			if (request.requestedDueAt < now()) return fail('Дата, которую просил разработчик, уже прошла. Выберите другой вариант.', { code: 'past' });
			t.dueAt = request.requestedDueAt;
			request.status = 'agreed';
			text = `Перенос срока согласован: новый срок ${t.dueAt.slice(0, 10).split('-').reverse().join('.')} ${t.dueAt.slice(11, 16)}`;
		} else if (decision === 'custom') {
			const errors = {};
			if (!validDateTime(custom.date, '12:00')) errors.date = 'Укажите дату';
			if (!TIME_PATTERN.test(String(custom.time || ''))) errors.time = 'Введите время от 00:00 до 23:59';
			if (!errors.date && !errors.time) {
				const value = `${custom.date}T${custom.time}`;
				if (value < now()) errors.date = 'Дата не может быть в прошлом';
				else if (value < t.startAt) errors.date = 'Срок не может быть раньше даты начала';
			}
			if (Object.keys(errors).length) return fail('Проверьте поля', { errors });
			t.dueAt = `${custom.date}T${custom.time}`;
			request.status = 'custom';
			text = `Руководитель предложил свою дату: новый срок ${custom.date.split('-').reverse().join('.')} ${custom.time}`;
		} else {
			request.status = 'refused';
			text = 'Перенос срока отклонён, срок остался прежним';
		}
		request.decidedAt = now();
		Store.addHistory(ticketId, text);
		if (t.assigneeId) Store.notify(t.assigneeId, ctx.project.id, `${t.number}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`, linkFor(t.assigneeId, ctx.project.id, ticketId, true));
		return finish(ctx);
	};

	const reviewContext = ticketId => {
		const ctx = context(ticketId, ['tester']);
		if (ctx.error) return ctx;
		if (ctx.ticket.status !== 'На проверке') return { error: 'Тикет уже проверен: его статус изменился' };
		if (ctx.ticket.reviewerId && ctx.ticket.reviewerId !== ctx.me.id) return { error: `Тикет уже проверяет ${Store.user(ctx.ticket.reviewerId).name}` };
		return ctx;
	};

	const takeReview = ticketId => {
		const ctx = reviewContext(ticketId);
		if (ctx.error) return fail(ctx.error);
		ctx.ticket.reviewerId = ctx.me.id;
		Store.addHistory(ticketId, `Проверка начата: ${ctx.me.name}`);
		return finish(ctx);
	};

	const accept = (ticketId, comment) => {
		const ctx = reviewContext(ticketId);
		if (ctx.error) return fail(ctx.error);
		const t = ctx.ticket;
		const fix = currentFix(t);
		fix.decision = 'accepted';
		fix.reviewComment = String(comment || '').trim();
		t.reviewerId = ctx.me.id;
		t.status = 'Завершён';
		t.releaseVersion = fix.version;
		if (!ctx.project.releases.some(r => r.version === fix.version)) ctx.project.releases.push({ version: fix.version, date: now().slice(0, 10) });
		Store.rejectOpenRequests(t);
		Store.addHistory(ticketId, `Исправление принято, релиз ${fix.version}`);
		if (t.assigneeId) Store.notify(t.assigneeId, ctx.project.id, `Исправление по тикету ${t.number} принято`, linkFor(t.assigneeId, ctx.project.id, ticketId, true));
		finish(ctx);
		return { ok: true, version: fix.version };
	};

	const returnForRework = (ticketId, comment) => {
		const ctx = reviewContext(ticketId);
		if (ctx.error) return fail(ctx.error);
		const text = String(comment || '').trim();
		if (!text) return fail('Заполните поле', { errors: { comment: 'Заполните поле' } });
		const t = ctx.ticket;
		const fix = currentFix(t);
		fix.decision = 'returned';
		fix.reviewComment = text;
		t.returnReason = { text, authorId: ctx.me.id, at: now() };
		t.reviewerId = null;
		t.status = 'На доработке';
		Store.addHistory(ticketId, 'Тикет возвращён на доработку');
		if (t.assigneeId) Store.notify(t.assigneeId, ctx.project.id, `Тикет ${t.number} возвращён на доработку`, linkFor(t.assigneeId, ctx.project.id, ticketId, true));
		return finish(ctx);
	};

	const attachFiles = (ticketId, files) => {
		const ctx = context(ticketId, ['developer', 'manager']);
		if (ctx.error) return fail(ctx.error);
		const t = ctx.ticket;
		if (t.assigneeId !== ctx.me.id || ['На проверке', 'Завершён'].includes(t.status)) return fail('Прикреплять файлы может исполнитель, пока тикет у него');
		files.forEach(f => t.attachments.push({ name: f.name, size: f.size, type: f.type }));
		Store.addHistory(ticketId, `Прикреплены файлы: ${files.map(f => f.name).join(', ')}`);
		return finish(ctx);
	};

	return {
		WORK_STATUSES, MAX_REQUESTS, linkFor, openRequest, attempts, currentFix,
		assign, sendToCommonList, managerTake, takeInWork, pause, submitFix, requestMove, decideMove,
		takeReview, accept, returnForRework, attachFiles
	};
})();
