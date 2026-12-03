(async () => {
	const ctx = await Shell.initAsync({ roles: ['manager'], active: 'settings', crumbs: project => [['Проекты', 'projects.html'], project.name, 'Настройки'] });
	if (!ctx) return;
	const { $ } = UI;
	const project = ctx.project;

	const form = $('#project-form');
	const chip = $('#repo-chip');
	const repoField = $('[data-field="repo"]');

	const fill = () => {
		$('#project-title').textContent = project.name;
		form.name.value = project.name;
		form.code.value = project.code;
		form.description.value = project.description || '';
		form.repo.value = project.repo;
		$('#owner-name').textContent = project.ownerName;
	};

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
	};
	const checkRepo = () => {
		const repo = form.repo.value.trim();
		if (!repo) {
			UI.setFieldError(repoField, 'Укажите ссылку на репозиторий');
			showRepo('idle');
			return;
		}
		const ok = Store.checkRepository(repo).ok;
		UI.setFieldError(repoField, ok ? '' : 'Репозиторий не найден или недоступен. Проверьте адрес и права доступа.');
		showRepo(ok ? 'ok' : 'error');
	};

	form.code.addEventListener('input', () => {
		form.code.value = form.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
	});
	form.repo.addEventListener('input', () => {
		UI.setFieldError(repoField, '');
		showRepo('idle');
	});
	$('#repo-check').addEventListener('click', checkRepo);

	form.addEventListener('submit', async e => {
		e.preventDefault();
		const data = {
			name: form.name.value,
			code: form.code.value,
			description: form.description.value,
			repo: form.repo.value
		};
		const errors = validate(data);
		if (Object.keys(errors).length) {
			UI.applyErrors(form, errors);
			showRepo(errors.repo ? 'error' : 'idle');
			return;
		}

		const submitBtn = $('button[type=submit]', form);
		submitBtn.disabled = true;
		try {
			const payload = {
				code: data.code.trim().toUpperCase(),
				name: data.name.trim(),
				description: data.description.trim(),
				repositoryUrl: data.repo.trim()
			};
			const res = await Api.projects.edit(project.id, payload);
			if (!res.ok) {
				const mapped = {};
				if (res.status === 409) mapped.code = 'Такой код проекта уже занят';
				else if (res.fieldErrors) {
					if (res.fieldErrors.code) mapped.code = res.fieldErrors.code;
					if (res.fieldErrors.name) mapped.name = res.fieldErrors.name;
					if (res.fieldErrors.description) mapped.description = res.fieldErrors.description;
					if (res.fieldErrors.repositoryUrl) mapped.repo = res.fieldErrors.repositoryUrl;
				}
				if (!Object.keys(mapped).length) mapped.name = res.error || 'Не удалось сохранить изменения';
				UI.applyErrors(form, mapped);
				showRepo(mapped.repo ? 'error' : 'idle');
				return;
			}
			project.code = payload.code;
			project.name = payload.name;
			project.description = payload.description;
			project.repo = payload.repositoryUrl;
			UI.clearFieldErrors(form);
			showRepo('idle');
			fill();
			document.querySelector('.crumbs').innerHTML = `<a href="projects.html">Проекты</a> / ${UI.esc(project.name)} / Настройки`;
			UI.toast('Настройки проекта сохранены');
		} finally {
			submitBtn.disabled = false;
		}
	});

	const openCount = project.openTicketsCount;
	$('#dp-name').textContent = project.name;
	$('#dp-lead').textContent = `Будут удалены ${openCount} ${UI.plural(openCount, ['открытый тикет', 'открытых тикета', 'открытых тикетов'])}, комментарии и вложения. Участники потеряют доступ к проекту. Это действие нельзя отменить.`;
	const confirmField = $('#confirm-field');
	const confirmInput = $('#confirm-name');
	const deleteBtn = $('#delete-confirm');
	const deleteProject = async () => {
		const confirmName = confirmInput.value.trim();
		if (confirmName !== project.name) {
			UI.setFieldError(confirmField, 'Название не совпадает с названием проекта');
			return;
		}
		deleteBtn.disabled = true;
		try {
			const res = await Api.projects.remove(project.id, confirmName);
			if (!res.ok) {
				UI.setFieldError(confirmField, res.error || 'Название не совпадает с названием проекта');
				return;
			}
			Api.setProjectId(null);
			UI.flash(`Проект «${project.name}» удалён`);
			location.href = 'projects.html';
		} finally {
			deleteBtn.disabled = false;
		}
	};
	deleteBtn.addEventListener('click', deleteProject);
	confirmInput.addEventListener('input', () => UI.setFieldError(confirmField, ''));
	confirmInput.addEventListener('keydown', e => {
		if (e.key === 'Enter') deleteProject();
	});
	$('[data-open="modal-delete-project"]').addEventListener('click', () => {
		confirmInput.value = '';
		UI.setFieldError(confirmField, '');
	});

	fill();
})();
