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

	const openRequest = ticket => (ticket.moveRequests || []).find(r => r.status === 'open') || null;
	const attempts = ticket => {
		const list = ticket.moveRequests || [];
		const used = list.length;
		return { used, left: Math.max(0, MAX_REQUESTS - used), open: openRequest(ticket) };
	};
	const currentFix = ticket => {
		const fixes = ticket.fixes || [];
		return fixes[fixes.length - 1] || null;
	};

	const assign = async (ticketId, developerMemberId) => {
		const res = await Api.tickets.assign(ticketId, developerMemberId);
		return res.ok ? { ok: true } : fail(res.error || 'Не удалось назначить исполнителя');
	};

	const sendToCommonList = async ticketId => {
		const res = await Api.tickets.sendToPool(ticketId);
		return res.ok ? { ok: true } : fail(res.error || 'Не удалось отправить тикет в общий список');
	};

	const managerTake = async ticketId => {
		const res = await Api.tickets.take(ticketId);
		return res.ok ? { ok: true } : fail(res.error || 'Не удалось взять тикет в работу');
	};

	const takeInWork = async (ticketId, currentStatus) => {
		const res = currentStatus === 'В общем списке'
			? await Api.tickets.take(ticketId)
			: await Api.tickets.startWork(ticketId);
		return res.ok ? { ok: true } : fail(res.error || 'Не удалось взять тикет в работу');
	};

	const pause = async ticketId => {
		const res = await Api.tickets.pause(ticketId);
		return res.ok ? { ok: true } : fail(res.error || 'Не удалось приостановить работу');
	};

	const submitFix = async (ticketId, data) => {
		const result = String(data.result || '').trim();
		const version = String(data.version || '').trim();
		const links = (data.links || []).map(l => String(l).trim());
		const errors = {};
		if (!result) errors.result = 'Заполните поле';
		if (!version) errors.version = 'Заполните поле';
		if (!links.some(Boolean)) errors.links = links.map((_, i) => i);
		if (Object.keys(errors).length) return fail('Заполните обязательные поля', { errors });

		const res = await Api.tickets.submitFix(ticketId, {
			result,
			commitLinks: links.filter(Boolean),
			releaseVersion: version
		});
		return res.ok ? { ok: true } : fail(res.error || 'Не удалось отправить исправление');
	};

	const requestMove = async (ticketId, data) => {
		const errors = {};
		if (!validDateTime(data.date, '12:00')) errors.date = 'Укажите дату';
		if (!TIME_PATTERN.test(String(data.time || ''))) errors.time = 'Введите время от 00:00 до 23:59';
		if (!errors.date && !errors.time) {
			const value = `${data.date}T${data.time}`;
			if (value < now()) errors.date = 'Дата не может быть в прошлом';
			else if (data.startAt && value <= data.startAt.slice(0, 16)) errors.date = 'Новый срок должен быть позже даты начала';
		}
		if (!String(data.reason || '').trim()) errors.reason = 'Укажите обоснование';
		if (Object.keys(errors).length) return fail('Проверьте поля', { errors });

		const res = await Api.tickets.requestDeadline(ticketId, `${data.date}T${data.time}:00`, data.reason.trim());
		return res.ok ? { ok: true } : fail(res.error || 'Не удалось отправить запрос');
	};

	const decideMove = async (ticketId, requestId, decision, custom = {}) => {
		let counterDate = null;
		if (decision === 'custom') {
			const errors = {};
			if (!validDateTime(custom.date, '12:00')) errors.date = 'Укажите дату';
			if (!TIME_PATTERN.test(String(custom.time || ''))) errors.time = 'Введите время от 00:00 до 23:59';
			if (!errors.date && !errors.time) {
				const value = `${custom.date}T${custom.time}`;
				if (value < now()) errors.date = 'Дата не может быть в прошлом';
				else if (custom.startAt && value <= custom.startAt.slice(0, 16)) errors.date = 'Срок должен быть позже даты начала';
			}
			if (Object.keys(errors).length) return fail('Проверьте поля', { errors });
			counterDate = `${custom.date}T${custom.time}:00`;
		}

		const res = await Api.tickets.resolveDeadline(ticketId, requestId, decision, counterDate);
		return res.ok ? { ok: true } : fail(res.error || 'Не удалось обработать запрос');
	};

	const takeReview = async ticketId => {
		const res = await Api.tickets.takeForCheck(ticketId);
		return res.ok ? { ok: true } : fail(res.error || 'Не удалось взять тикет на проверку');
	};

	const accept = async (ticketId, comment, version = '') => {
		const res = await Api.tickets.accept(ticketId, String(comment || '').trim() || null);
		return res.ok ? { ok: true, version } : fail(res.error || 'Не удалось принять исправление');
	};

	const returnForRework = async (ticketId, comment) => {
		const text = String(comment || '').trim();
		if (!text) return fail('Заполните поле', { errors: { comment: 'Заполните поле' } });
		const res = await Api.tickets.returnFix(ticketId, text);
		return res.ok ? { ok: true } : fail(res.error || 'Не удалось вернуть тикет на доработку');
	};

	const attachFiles = async (ticketId, files) => {
		for (const file of files) {
			const res = await Api.tickets.uploadAttachment(ticketId, file.raw || file);
			if (!res.ok) return fail(res.error || 'Не удалось загрузить файл');
		}
		return { ok: true };
	};

	return {
		WORK_STATUSES, MAX_REQUESTS, openRequest, attempts, currentFix,
		assign, sendToCommonList, managerTake, takeInWork, pause, submitFix, requestMove, decideMove,
		takeReview, accept, returnForRework, attachFiles
	};
})();
