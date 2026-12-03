(async () => {
	const ctx = await Shell.initAsync({ project: false, active: 'projects', crumbs: ['Рабочее пространство', 'Проекты'] });
	if (!ctx) return;
	const { $, esc } = UI;

	const list = $('#projects');
	const searchInput = $('#project-search');
	let allProjects = [];
	const roleLabel = proj => proj.role ? `Вы — ${Store.ROLES[proj.role].toLowerCase()}` : 'Роль не назначена';

	const cardHtml = proj => {
		const gear = proj.role === 'manager'
			? `<a class="gear" href="project-settings.html?project=${proj.id}" aria-label="Настройки проекта «${esc(proj.name)}»">${UI.icon('settings')}</a>`
			: '';
		return `<article class="project">
			<a class="link-card" href="#" data-enter="${proj.id}" aria-label="Открыть проект «${esc(proj.name)}»"></a>
			${gear}
			<div class="code">${esc(proj.code)}</div>
			<h3>${esc(proj.name)}</h3>
			<p class="desc-clamp">${esc(proj.description)}</p>
			<div class="stats">
				<div><strong>${proj.openTicketsCount}</strong><span>${UI.plural(proj.openTicketsCount, ['открытый тикет', 'открытых тикета', 'открытых тикетов'])}</span></div>
				<div><strong>${proj.membersCount}</strong><span>${UI.plural(proj.membersCount, ['участник', 'участника', 'участников'])}</span></div>
			</div>
			<div class="meta">${UI.icon('branch')}${esc(Store.repoLabel(proj.repo) || 'Репозиторий не указан')}</div>
			<div class="meta role"><span class="avatar sm">${UI.initials(ctx.user.name)}</span>${roleLabel(proj)}</div>
		</article>`;
	};

	const render = () => {
		const query = searchInput.value.trim().toLowerCase();
		const cards = allProjects.filter(p => !query || p.name.toLowerCase().includes(query) || p.code.toLowerCase().includes(query));
		const firstName = ctx.user.name.split(' ')[0];
		$('#welcome-text').textContent = allProjects.length
			? `${firstName}, вам доступно ${allProjects.length} ${UI.plural(allProjects.length, ['проект', 'проекта', 'проектов'])}. Выберите проект, чтобы продолжить работу.`
			: `${firstName}, у вас пока нет проектов. Создайте проект или войдите по коду приглашения.`;
		$('#projects-title').textContent = `Все проекты · ${allProjects.length}`;
		if (!cards.length) {
			list.innerHTML = `<div class="empty" style="grid-column:1/-1"><b>${allProjects.length ? 'Ничего не найдено' : 'Проектов пока нет'}</b>${allProjects.length ? 'Измените запрос поиска.' : 'Создайте новый проект или войдите в существующий по коду приглашения.'}</div>`;
			return;
		}
		list.innerHTML = cards.map(cardHtml).join('');
	};

	const loadProjects = async () => {
		const res = await Api.projects.list();
		if (!res.ok) {
			UI.toast(res.error || 'Не удалось загрузить проекты');
			return;
		}
		allProjects = (res.data || []).map(Api.normalizeProject);
		render();
	};

	const enter = id => {
		const proj = allProjects.find(p => p.id === id);
		if (!proj || !proj.role) {
			UI.toast('Руководитель ещё не назначил вам роль в этом проекте');
			return;
		}
		Api.setProjectId(id);
		if (proj.role === 'manager') location.href = 'tickets.html';
		else if (proj.role === 'tester') location.href = 'my-tickets.html';
		else location.href = 'dev-tickets.html';
	};

	list.addEventListener('click', e => {
		const link = e.target.closest('[data-enter]');
		if (!link) return;
		e.preventDefault();
		enter(link.dataset.enter);
	});

	$('#search-toggle').addEventListener('click', () => {
		searchInput.classList.toggle('open');
		if (searchInput.classList.contains('open')) searchInput.focus();
		else {
			searchInput.value = '';
			render();
		}
	});
	searchInput.addEventListener('input', render);

	const codeInput = $('#invite-code');
	const codeField = $('#invite-field');
	const joinBtn = $('#join-confirm');
	const confirmJoin = async () => {
		const code = codeInput.value.trim();
		if (!code) {
			UI.setFieldError(codeField, 'Введите код приглашения');
			return;
		}
		joinBtn.disabled = true;
		try {
			const res = await Api.projects.join(code);
			if (!res.ok) {
				const msg = res.status === 404
					? 'Неверный код приглашения'
					: (res.error || 'Не удалось войти в проект');
				UI.setFieldError(codeField, msg);
				return;
			}
			UI.closeModals();
			codeInput.value = '';
			await loadProjects();
			const joined = allProjects.find(p => p.id === res.data);
			UI.toast(joined
				? `Вы вошли в проект «${joined.name}». Руководитель назначит вам роль.`
				: 'Вы вошли в проект. Руководитель назначит вам роль.');
		} finally {
			joinBtn.disabled = false;
		}
	};
	joinBtn.addEventListener('click', confirmJoin);
	codeInput.addEventListener('input', () => UI.setFieldError(codeField, ''));
	codeInput.addEventListener('keydown', e => {
		if (e.key === 'Enter') confirmJoin();
	});
	$('[data-open="modal-join"]').addEventListener('click', () => {
		codeInput.value = '';
		UI.setFieldError(codeField, '');
	});

	await loadProjects();
})();
