(async () => {
	const ctx = await Shell.initAsync({ project: false, active: 'projects', crumbs: [['Проекты', 'projects.html'], 'Новый проект'] });
	if (!ctx) return;
	const { $ } = UI;

	const form = $('#project-form');
	const chip = $('#repo-chip');
	const sub = $('#np-sub');
	const subDefault = sub.textContent;
	const fail = $('#np-fail');
	$('#manager-name').textContent = ctx.user.name;

	const values = () => ({
		name: form.name.value,
		code: form.code.value,
		description: form.description.value,
		repo: form.repo.value
	});

	const validate = data => {
		const errors = {};
		const name = String(data.name || '').trim();
		const code = String(data.code || '').trim().toUpperCase();
		const description = String(data.description || '').trim();
		const repo = String(data.repo || '').trim();
		if (!name) errors.name = 'Введите название проекта';
		else if (name.length > 100) errors.name = 'Название не длиннее 100 символов';
		if (!code) errors.code = 'Введите код проекта';
		else if (!/^[A-Z0-9]{2,6}$/.test(code)) errors.code = 'Код: от 2 до 6 латинских букв или цифр';
		if (description.length > 2000) errors.description = 'Описание не длиннее 2000 символов';
		if (!repo) errors.repo = 'Укажите ссылку на репозиторий';
		else if (!Store.checkRepository(repo).ok) errors.repo = 'Репозиторий не найден или недоступен. Проверьте адрес и права доступа.';
		return errors;
	};

	const showRepo = state => {
		chip.className = `chip ${state === 'ok' ? 'chip-ok' : 'chip-danger'}${state === 'idle' ? ' hidden' : ''}`;
		chip.textContent = state === 'ok' ? 'Репозиторий доступен' : 'Ошибка проверки';
		$('#repo-check').textContent = state === 'error' ? 'Проверить ещё раз' : 'Проверить репозиторий';
		fail.classList.toggle('hidden', state !== 'error');
		sub.textContent = state === 'error' ? 'Не удалось подтвердить Git-репозиторий. Проверьте ссылку ниже.' : subDefault;
	};

	const checkRepo = () => {
		const repo = form.repo.value.trim();
		if (!repo) {
			UI.setFieldError($('[data-field="repo"]'), 'Укажите ссылку на репозиторий');
			showRepo('idle');
			return;
		}
		const ok = Store.checkRepository(repo).ok;
		UI.setFieldError($('[data-field="repo"]'), ok ? '' : 'Репозиторий не найден или недоступен. Проверьте адрес и права доступа.');
		showRepo(ok ? 'ok' : 'error');
	};

	form.code.addEventListener('input', () => {
		form.code.value = form.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
	});
	form.repo.addEventListener('input', () => {
		UI.setFieldError($('[data-field="repo"]'), '');
		showRepo('idle');
	});
	$('#repo-check').addEventListener('click', checkRepo);

	form.addEventListener('submit', async e => {
		e.preventDefault();
		const data = values();
		const errors = validate(data);
		if (Object.keys(errors).length) {
			UI.applyErrors(form, errors);
			showRepo(errors.repo ? 'error' : 'idle');
			if (errors.repo) UI.setFieldError($('[data-field="repo"]'), errors.repo);
			return;
		}

		const submitBtn = $('button[type=submit]', form);
		submitBtn.disabled = true;
		try {
			const payload = {
				code: data.code.trim().toUpperCase(),
				name: data.name.trim(),
				description: data.description.trim() || null,
				repositoryUrl: data.repo.trim()
			};
			const res = await Api.projects.create(payload);
			if (!res.ok) {
				const mapped = {};
				if (res.status === 409) mapped.code = 'Такой код проекта уже занят';
				else if (res.fieldErrors) {
					if (res.fieldErrors.code) mapped.code = res.fieldErrors.code;
					if (res.fieldErrors.name) mapped.name = res.fieldErrors.name;
					if (res.fieldErrors.description) mapped.description = res.fieldErrors.description;
					if (res.fieldErrors.repositoryUrl) mapped.repo = res.fieldErrors.repositoryUrl;
				}
				if (!Object.keys(mapped).length) mapped.name = res.error || 'Не удалось создать проект';
				UI.applyErrors(form, mapped);
				showRepo(mapped.repo ? 'error' : 'idle');
				return;
			}
			UI.flash(`Проект «${payload.name}» создан`);
			location.href = 'projects.html';
		} finally {
			submitBtn.disabled = false;
		}
	});
})();
