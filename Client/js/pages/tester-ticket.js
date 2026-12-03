(async () => {
	const ctx = await Shell.initAsync({ roles: ['tester'], active: 'tickets', crumbs: project => [project.name, ['Мои тикеты', 'my-tickets.html'], 'Тикет'] });
	if (!ctx) return;

	const { $, esc, icon } = UI;
	const id = ctx.params.get('id');
	if (!id) {
		location.replace('my-tickets.html');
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

	const render = () => {
		const t = currentTicket;
		if (!t) {
			location.replace('my-tickets.html');
			return;
		}
		const onReview = t.status === 'На проверке';
		const lockedByOther = Boolean(onReview && t.reviewerId && t.reviewerId !== meMemberId);
		const mine = Boolean(meMemberId && t.reviewerId === meMemberId);
		const back = onReview ? 'my-tickets.html?tab=review' : 'my-tickets.html';
		document.title = `${t.number} ${t.title} — Контур`;
		document.querySelector('.crumbs').innerHTML = `${esc(ctx.project.name)} / <a href="${back}">${onReview ? 'На проверке' : 'Мои тикеты'}</a> / ${esc(t.number)}`;
		$('#t-title').textContent = t.title;
		const fix = Workflow.currentFix(t);
		const tail = onReview && fix ? `Исправил ${fix.authorName}` : `Автор ${t.authorName}`;
		$('#t-sub').textContent = `${t.number} · ${t.status} · ${tail}`;

		const off = lockedByOther ? ' disabled' : '';
		const actions = [`<a class="btn" href="${back}">Назад</a>`];
		if (onReview) {
			actions.push(`<button class="btn" id="return-open" type="button"${off}>На доработку</button>`);
			if (!mine) actions.push(`<button class="btn btn-primary" id="take-review" type="button"${off}>${icon('play')}Взять ${esc(t.number)} в работу</button>`);
			actions.push(`<button class="btn btn-primary" id="accept-open" type="button"${off}>Принять</button>`);
		}
		$('#t-actions').innerHTML = actions.join('');

		const banners = [];
		if (notice) banners.push(TicketView.banner(notice.type, notice.title, notice.text));
		if (lockedByOther) banners.push(TicketView.banner('info', `Тикет проверяет ${t.verifierName}`, 'Принять или вернуть исправление может только тестировщик, взявший тикет на проверку.'));
		if (mine && onReview) banners.push(TicketView.banner('info', 'Проверка закреплена за вами', 'Другие тестировщики не смогут начать проверку этого тикета.'));
		if (t.status === 'На доработке' && t.returnReason) banners.push(TicketView.banner('error', 'Тикет возвращён на доработку', `${t.returnReason.authorName}: «${t.returnReason.text}»`));
		$('#banners').innerHTML = banners.join('');

		TicketView.fill(t, ctx.project);
	};

	const report = result => {
		notice = { type: 'error', title: result.error, text: '' };
		UI.closeModals();
		render();
		window.scrollTo({ top: 0, behavior: 'smooth' });
	};

	if (!await loadTicket()) {
		location.replace('my-tickets.html');
		return;
	}

	document.addEventListener('click', async e => {
		if (e.target.closest('#take-review')) {
			const result = await Workflow.takeReview(id);
			if (!result.ok) report(result);
			else {
				await loadTicket();
				notice = { type: 'success', title: 'Вы взяли тикет на проверку', text: 'Проверьте программу вне системы, затем примите исправление или верните его разработчику.' };
				render();
			}
		} else if (e.target.closest('#accept-open')) {
			$('#accept-comment').value = '';
			UI.openModal('modal-accept');
		} else if (e.target.closest('#return-open')) {
			$('#return-comment').value = '';
			UI.setFieldError($('#return-field'), '');
			UI.openModal('modal-return');
		}
	});

	$('#accept-submit').addEventListener('click', async () => {
		const fix = Workflow.currentFix(currentTicket);
		const result = await Workflow.accept(id, $('#accept-comment').value, fix ? fix.version : '');
		if (!result.ok) {
			report(result);
			return;
		}
		const releaseNote = result.version ? `, релиз ${result.version}` : '';
		UI.flash(`Исправление принято. Тикет завершён${releaseNote}`);
		location.href = 'my-tickets.html?tab=review';
	});

	$('#return-submit').addEventListener('click', async () => {
		const result = await Workflow.returnForRework(id, $('#return-comment').value);
		if (!result.ok) {
			if (result.errors) UI.setFieldError($('#return-field'), result.errors.comment);
			else report(result);
			return;
		}
		UI.flash('Тикет возвращён разработчику на доработку');
		location.href = 'my-tickets.html?tab=review';
	});
	$('#return-comment').addEventListener('input', () => UI.setFieldError($('#return-field'), ''));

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

	render();
})();
