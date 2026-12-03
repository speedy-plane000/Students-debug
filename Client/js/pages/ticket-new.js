(async () => {
	const ctx = await Shell.initAsync({ roles: ['tester'], active: 'tickets', crumbs: project => [project.name, ['Мои тикеты', 'my-tickets.html'], 'Новый тикет'] });
	if (!ctx) return;
	const { $ } = UI;
	const form = $('#ticket-form');
	const alertBox = $('#form-alert');
	const pad = n => String(n).padStart(2, '0');
	const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
	const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

	const projRes = await Api.projects.list();
	const testerProjects = projRes.ok && Array.isArray(projRes.data)
		? projRes.data.map(Api.normalizeProject).filter(p => p.role === 'tester')
		: [ctx.project];

	form.projectId.innerHTML = testerProjects.map(p => `<option value="${p.id}">${UI.esc(p.name)}</option>`).join('');
	form.projectId.value = ctx.project.id;

	const now = new Date();
	form.startDate.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	form.startTime.value = `${pad(now.getHours())}:${pad(now.getMinutes())}`;

	const files = UI.attachments({ button: $('#attach-btn'), input: $('#attach-input'), list: $('#attach-list'), errorBox: $('#attach-errors') });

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
		if (!testerProjects.some(p => p.id === data.projectId)) errors.projectId = 'Выберите проект';
		if (!Store.PRIORITIES.includes(data.priority)) errors.priority = 'Выберите приоритет';
		if (!isValidDate(data.startDate)) errors.startDate = 'Укажите дату начала';
		if (!TIME_PATTERN.test(String(data.startTime || ''))) errors.startTime = 'Введите время от 00:00 до 23:59.';
		if (!isValidDate(data.dueDate)) errors.dueDate = 'Укажите срок выполнения';
		if (!TIME_PATTERN.test(String(data.dueTime || ''))) errors.dueTime = 'Введите время от 00:00 до 23:59.';
		if (!errors.startDate && !errors.startTime && !errors.dueDate && !errors.dueTime) {
			const start = `${data.startDate}T${data.startTime}`;
			const due = `${data.dueDate}T${data.dueTime}`;
			if (due < start) errors.dueDate = 'Срок не может быть раньше даты начала.';
			else if (due < Store.toLocalIso(new Date())) errors.dueDate = 'Срок не может быть в прошлом.';
		}
		return errors;
	};

	const readValues = () => ({
		title: form.title.value, description: form.description.value, steps: form.steps.value,
		expected: form.expected.value, actual: form.actual.value, comment: form.comment.value,
		projectId: form.projectId.value, priority: form.priority.value,
		startDate: form.startDate.value, startTime: form.startTime.value,
		dueDate: form.dueDate.value, dueTime: form.dueTime.value
	});

	const showErrors = errors => {
		UI.applyErrors(form, errors);
		const count = Object.keys(errors).length;
		$('#alert-title').textContent = `Тикет не создан — исправьте ${count} ${UI.plural(count, ['ошибку', 'ошибки', 'ошибок'])}`;
		$('#alert-text').textContent = 'Проверьте выделенные поля. Введённые данные сохранены в форме.';
		alertBox.classList.remove('hidden');
		$('#nt-sub').textContent = 'Проверьте сроки и вложения перед отправкой.';
		window.scrollTo({ top: 0, behavior: 'smooth' });
	};

	let busy = false;
	const submit = async () => {
		if (busy) return;
		const data = readValues();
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
				expectedResult: data.expected.trim() || null,
				actualResult: data.actual.trim() || null,
				priority: Api.MAP.priorityToApi(data.priority),
				plannedStart: `${data.startDate}T${data.startTime}:00`,
				deadline: `${data.dueDate}T${data.dueTime}:00`,
				projectId: data.projectId
			};
			const res = await Api.tickets.create(payload);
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
				if (!Object.keys(mapped).length) mapped.title = res.error || 'Не удалось создать тикет';
				showErrors(mapped);
				return;
			}

			const ticketId = res.data;
			const commentText = data.comment.trim();
			if (commentText) {
				await Api.tickets.addComment(ticketId, commentText);
			}
			const uploadFiles = files.get().filter(f => f.raw);
			const uploadProblems = [];
			for (const f of uploadFiles) {
				const upRes = await Api.tickets.uploadAttachment(ticketId, f.raw);
				if (!upRes.ok) uploadProblems.push(f.name);
			}

			const detailsRes = await Api.tickets.getById(ticketId);
			const numberLabel = detailsRes.ok && detailsRes.data ? detailsRes.data.formattedNumber : '';
			const warn = uploadProblems.length ? ` (не загружены файлы: ${uploadProblems.join(', ')})` : '';
			UI.flash(`Тикет ${numberLabel} создан и отправлен руководителю${warn}`);
			location.href = 'my-tickets.html';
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
