(async () => {
	const ctx = await Shell.initAsync({ roles: ['manager'], active: 'members', crumbs: project => [project.name, 'Участники'] });
	if (!ctx) return;
	const { $, $$, esc } = UI;
	const project = ctx.project;
	const ROLE_INFO = {
		manager: 'Управляет проектом, участниками и тикетами. Может брать тикеты в работу.',
		developer: 'Сможет брать тикеты в работу, оставлять комментарии и отправлять исправления на проверку.',
		tester: 'Создаёт тикеты и проверяет результат исправления.'
	};
	let membersList = ctx.members || [];
	let ticketsList = ctx.tickets || [];
	let target = null;

	$('#invite-lead').textContent = `Участник получит код для входа в проект «${project.name}».`;
	$('#members-note').textContent = `Роль определяет доступные действия с тикетами. Изменения применяются только к проекту «${project.name}».`;

	const row = m => {
		const isMe = m.userId === ctx.user.id;
		const role = m.role ? Store.ROLES[m.role] : '<span class="role-none">Роль не назначена</span>';
		const status = m.status === 'active' ? '<span class="chip chip-ok">Активен</span>' : '<span class="chip chip-warn">Приглашён</span>';
		const actions = m.isOwner
			? '<span>Владелец проекта</span>'
			: `<button type="button" data-act="role" data-member="${m.id}">Изменить роль</button><button class="del" type="button" data-act="remove" data-member="${m.id}">Удалить</button>`;
		return `<div class="t-row"><div class="person"><span class="avatar lg">${UI.initials(m.name)}</span><div><b>${esc(m.name)}${isMe ? ' · Вы' : ''}</b><small>${esc(m.email)}</small></div></div><div class="role-cell">${role}</div><div>${status}</div><div class="act-links">${actions}</div></div>`;
	};

	const render = () => {
		const sorted = [...membersList].sort((a, b) => (a.role === 'manager' ? 0 : 1) - (b.role === 'manager' ? 0 : 1));
		$('#members-sub').textContent = `${project.name} · ${sorted.length} ${UI.plural(sorted.length, ['участник', 'участника', 'участников'])} · Управление доступом и ролями`;
		$('#members-body').innerHTML = sorted.map(row).join('');
	};

	const reloadData = async () => {
		const [mRes, tRes] = await Promise.all([
			Api.projects.members(project.id),
			Api.tickets.byProject(project.id)
		]);
		if (mRes.ok && Array.isArray(mRes.data)) membersList = mRes.data.map(Api.normalizeMember);
		if (tRes.ok && Array.isArray(tRes.data)) ticketsList = tRes.data.map(Api.normalizeTicketShort);
		render();
	};

	const email = $('#invite-email');
	const emailField = $('#invite-email-field');
	const sent = $('#invite-sent');
	const inviteBtn = $('#invite-done');
	let inviteSent = false;
	const resetInvite = () => {
		inviteSent = false;
		sent.classList.add('hidden');
		email.value = '';
		email.readOnly = false;
		UI.setFieldError(emailField, '');
	};
	const sendInvite = async () => {
		if (inviteSent) {
			UI.closeModals();
			return;
		}
		const value = email.value.trim();
		if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
			UI.setFieldError(emailField, 'Введите корректный email');
			return;
		}
		inviteBtn.disabled = true;
		try {
			const res = await Api.projects.invite(project.id, value);
			if (!res.ok) {
				const msg = res.status === 404
					? 'Аккаунт с таким email не найден'
					: res.status === 409
						? 'Этот человек уже участвует в проекте'
						: (res.fieldErrors && res.fieldErrors.email)
							? 'Введите корректный email'
							: (res.error || 'Не удалось отправить приглашение');
				UI.setFieldError(emailField, msg);
				return;
			}
			inviteSent = true;
			email.readOnly = true;
			$('#invite-sent-email').textContent = res.data.email;
			$('#invite-sent-code').textContent = `Код входа: ${res.data.inviteCode}`;
			sent.classList.remove('hidden');
			await reloadData();
		} finally {
			inviteBtn.disabled = false;
		}
	};
	$('#invite-open').addEventListener('click', resetInvite);
	inviteBtn.addEventListener('click', sendInvite);
	email.addEventListener('input', () => UI.setFieldError(emailField, ''));
	email.addEventListener('keydown', e => {
		if (e.key === 'Enter') sendInvite();
	});
	$$('[data-close]', $('#modal-invite')).forEach(b => b.addEventListener('click', render));

	const roleSelect = $('#new-role');
	const syncRoleInfo = () => {
		$('#role-info-title').textContent = Store.ROLES[roleSelect.value];
		$('#role-info-text').textContent = ROLE_INFO[roleSelect.value];
	};
	roleSelect.addEventListener('change', syncRoleInfo);

	$('#members-body').addEventListener('click', e => {
		const button = e.target.closest('[data-act]');
		if (!button) return;
		target = membersList.find(m => m.id === button.dataset.member);
		if (!target) return;
		if (button.dataset.act === 'role') {
			$('#role-lead').textContent = `Новая роль будет действовать только в проекте «${project.name}».`;
			$('#role-ava').textContent = UI.initials(target.name);
			$('#role-name').textContent = target.name;
			$('#role-email').textContent = target.email;
			$('#cur-role').value = target.role ? Store.ROLES[target.role] : 'Не назначена';
			roleSelect.value = target.role || 'tester';
			syncRoleInfo();
			UI.openModal('modal-role');
		} else {
			const openTickets = ticketsList.filter(t => t.assigneeId === target.id && t.status !== 'Завершён' && t.status !== 'На проверке').length;
			$('#rm-name').textContent = target.name;
			$('#rm-project').textContent = project.name;
			$('#rm-line').textContent = `${target.name} · ${target.email}`;
			$('#rm-role').textContent = target.role ? Store.ROLES[target.role] : 'Не назначена';
			$('#rm-alert-title').textContent = openTickets ? `Открытых назначенных тикетов: ${openTickets}` : 'Открытых назначенных тикетов нет';
			$('#rm-alert-text').textContent = openTickets ? 'Они вернутся в общий список. Доступ к другим проектам не изменится.' : 'Доступ к другим проектам не изменится.';
			UI.openModal('modal-remove');
		}
	});

	const roleSaveBtn = $('#role-save');
	roleSaveBtn.addEventListener('click', async () => {
		if (!target) return;
		roleSaveBtn.disabled = true;
		try {
			const nextRole = roleSelect.value;
			const res = await Api.projects.setRole(project.id, target.id, nextRole);
			UI.closeModals();
			if (res.ok) {
				if (target.userId === ctx.user.id && nextRole !== 'manager') {
					UI.flash(`Ваша роль изменена: ${Store.ROLES[nextRole]}`);
					location.href = nextRole === 'tester' ? 'my-tickets.html' : 'dev-tickets.html';
					return;
				}
				await reloadData();
				UI.toast(`Роль сохранена: ${Store.ROLES[nextRole]}`);
			} else {
				UI.toast(res.error || 'Не удалось изменить роль');
			}
		} finally {
			roleSaveBtn.disabled = false;
		}
	});

	const removeConfirmBtn = $('#remove-confirm');
	removeConfirmBtn.addEventListener('click', async () => {
		if (!target) return;
		removeConfirmBtn.disabled = true;
		try {
			const res = await Api.projects.removeMember(project.id, target.id);
			UI.closeModals();
			if (res.ok) {
				if (target.userId === ctx.user.id) {
					Api.setProjectId(null);
					UI.flash('Вы вышли из проекта');
					location.href = 'projects.html';
					return;
				}
				await reloadData();
				UI.toast('Участник удалён из проекта');
			} else {
				UI.toast(res.error || 'Не удалось удалить участника');
			}
		} finally {
			removeConfirmBtn.disabled = false;
		}
	});

	render();
})();
