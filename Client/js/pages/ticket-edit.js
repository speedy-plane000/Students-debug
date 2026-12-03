(async () => {
	const ctx = await Shell.initAsync({ roles: ['manager'], active: 'tickets', crumbs: project => [project.name, ['Входящие', 'tickets.html'], 'Изменение'] });
	if (!ctx) return;

	const ticketId = ctx.params.get('id');
	if (!ticketId) {
		location.replace('tickets.html');
		return;
	}
	const ticketRes = await Api.tickets.getById(ticketId);
	const found = ticketRes.ok && ticketRes.data ? Api.normalizeTicketDetails(ticketRes.data) : null;
	if (!found || found.projectId !== ctx.project.id || ['На проверке', 'Завершён'].includes(found.status)) {
		location.replace('tickets.html');
		return;
	}

	const { $ } = UI;
	const id = found.id;
	const form = $('#ticket-form');
	const alertBox = $('#form-alert');
	const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
	const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

	const projRes = await Api.projects.list();
	const managedProjects = projRes.ok && Array.isArray(projRes.data)
		? projRes.data.map(Api.normalizeProject).filter(p => p.role === 'manager')
		: [ctx.project];

	const toLocalParts = iso => {
		const d = new Date(iso);
		const local = Number.isNaN(d.getTime()) ? String(iso || '') : Store.toLocalIso(d);
		return { date: local.slice(0, 10), time: local.slice(11, 16) };
	};
	const startParts = toLocalParts(found.startAt);
	const dueParts = toLocalParts(found.dueAt);
	const initialDueKey = `${dueParts.date}T${dueParts.time}`;

	$('#te-sub').textContent = `${found.number} · ${found.title}`;
	$('#cancel-link').href = `ticket.html?id=${id}`;

	form.projectId.innerHTML = managedProjects.map(p => `<option value="${p.id}">${UI.esc(p.name)}</option>`).join('');
	form.projectId.value = found.projectId;
	form.title.value = found.title;
	form.description.value = found.description;
	form.steps.value = found.steps;
	form.expected.value = found.expected;
	form.actual.value = found.actual;
	form.priority.value = found.priority;
	form.startDate.value = startParts.date;
	form.startTime.value = startParts.time;
	form.dueDate.value = dueParts.date;
	form.dueTime.value = dueParts.time;

	const files = UI.attachments({ button: $('#attach-btn'), input: $('#attach-input'), list: $('#attach-list'), errorBox: $('#attach-errors'), initial: found.attachments });

	const isValidDate = v => {
		if (!DATE_PATTERN.test(String(v || ''))) return false;
		const d = new Date(`${v}T00:00`);
		return !Number.isNaN(d.getTime()) && Store.toLocalIso(d).slice(0, 10) === v;
	};

	const validate = data => {
		const errors = {};
		const title = String(data.title || '').trim();
		if (!title) errors.title = 'Введите название';
		else if (title.length > 200) errors.title = 'Название не длиннее 200 символов';
		if (!String(data.description || '').trim()) errors.description = 'Введите описание';
		if (!String(data.steps || '').trim()) errors.steps = 'Опишите шаги воспроизведения';
		if (!managedProjects.some(p => p.id === data.projectId)) errors.projectId = 'Выбрать можно только проект, где вы руководитель';
		if (!Store.PRIORITIES.includes(data.priority)) errors.priority = 'Выберите приоритет';
		if (!isValidDate(data.startDate)) errors.startDate = 'Укажите дату начала';
		if (!TIME_PATTERN.test(String(data.startTime || ''))) errors.startTime = 'Введите время от 00:00 до 23:59.';
		if (!isValidDate(data.dueDate)) errors.dueDate = 'Укажите срок выполнения';
		if (!TIME_PATTERN.test(String(data.dueTime || ''))) errors.dueTime = 'Введите время от 00:00 до 23:59.';
		if (!errors.startDate && !errors.startTime && !errors.dueDate && !errors.dueTime) {
			const start = `${data.startDate}T${data.startTime}`;
			const due = `${data.dueDate}T${data.dueTime}`;
			if (due < start) errors.dueDate = 'Срок не может быть раньше даты начала.';
			else if (due !== initialDueKey && due < Store.toLocalIso(new Date())) errors.dueDate = 'Срок не может быть в прошлом.';
		}
		return errors;
	};

	const showErrors = errors => {
		UI.applyErrors(form, errors);
		const count = Object.keys(errors).length;
		$('#alert-title').textContent = 'Изменения не сохранены';
		$('#alert-text').textContent = `Проверьте выделенные поля (${count}). Текущие данные тикета не изменились.`;
		alertBox.classList.remove('hidden');
		window.scrollTo({ top: 0, behavior: 'smooth' });
	};

	let busy = false;
	const submit = async () => {
		if (busy) return;
		const data = {
			title: form.title.value, description: form.description.value, steps: form.steps.value,
			expected: form.expected.value, actual: form.actual.value, comment: form.comment.value,
			projectId: form.projectId.value, priority: form.priority.value,
			startDate: form.startDate.value, startTime: form.startTime.value,
			dueDate: form.dueDate.value, dueTime: form.dueTime.value
		};
		const errors = validate(data);
		if (Object.keys(errors).length) {
			showErrors(errors);
			return;
		}
		busy = true;
		$('#submit-top').disabled = true;
		try {
			const payload = {
				title: data.title.trim(),
				description: data.description.trim(),
				steps: data.steps.trim(),
				expectedResult: data.expected.trim(),
				actualResult: data.actual.trim(),
				priority: Api.MAP.priorityToApi(data.priority),
				plannedStart: `${data.startDate}T${data.startTime}:00`,
				deadline: `${data.dueDate}T${data.dueTime}:00`,
				projectId: data.projectId
			};
			const res = await Api.tickets.edit(id, payload);
			if (!res.ok) {
				const mapped = {};
				if (res.fieldErrors) {
					if (res.fieldErrors.title) mapped.title = res.fieldErrors.title;
					if (res.fieldErrors.description) mapped.description = res.fieldErrors.description;
					if (res.fieldErrors.steps) mapped.steps = res.fieldErrors.steps;
					if (res.fieldErrors.priority) mapped.priority = res.fieldErrors.priority;
					if (res.fieldErrors.plannedStart) mapped.startDate = res.fieldErrors.plannedStart;
					if (res.fieldErrors.deadline) mapped.dueDate = res.fieldErrors.deadline;
					if (res.fieldErrors.projectId) mapped.projectId = res.fieldErrors.projectId;
				}
				if (!Object.keys(mapped).length) mapped.projectId = res.error || 'Не удалось сохранить изменения';
				showErrors(mapped);
				return;
			}

			const commentText = data.comment.trim();
			if (commentText) {
				await Api.tickets.addComment(id, commentText);
			}
			const newFiles = files.get().filter(f => f.raw);
			const uploadProblems = [];
			for (const f of newFiles) {
				const upRes = await Api.tickets.uploadAttachment(id, f.raw);
				if (!upRes.ok) uploadProblems.push(f.name);
			}

			const warn = uploadProblems.length ? ` (не загружены файлы: ${uploadProblems.join(', ')})` : '';
			UI.flash(`Изменения сохранены${warn}`);
			location.href = payload.projectId === found.projectId ? `ticket.html?id=${id}` : 'tickets.html';
		} finally {
			busy = false;
			$('#submit-top').disabled = false;
		}
	};

	form.addEventListener('submit', e => {
		e.preventDefault();
		submit();
	});
	$('#submit-top').addEventListener('click', submit);
	form.addEventListener('input', e => {
		const field = e.target.closest('.field');
		if (field && field.classList.contains('invalid')) UI.setFieldError(field, '');
	});
})();
