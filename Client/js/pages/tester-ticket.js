const ctx = Shell.init({ roles: ['tester'], active: 'tickets', crumbs: project => [project.name, ['Мои тикеты', 'my-tickets.html'], 'Тикет'] });
const found = ctx ? Store.ticket(ctx.params.get('id')) : null;
if (ctx && (!found || found.projectId !== ctx.project.id)) location.replace('my-tickets.html');
else if (ctx) {
	const { $, esc, icon } = UI;
	const id = found.id;
	const me = ctx.user.id;
	let notice = null;

	const render = () => {
		Store.reload();
		const t = Store.ticket(id);
		if (!t) {
			location.replace('my-tickets.html');
			return;
		}
		const onReview = t.status === 'На проверке';
		const lockedByOther = onReview && t.reviewerId && t.reviewerId !== me;
		const mine = t.reviewerId === me;
		const back = onReview ? 'my-tickets.html?tab=review' : 'my-tickets.html';
		document.title = `${t.number} ${t.title} — Контур`;
		document.querySelector('.crumbs').innerHTML = `${esc(ctx.project.name)} / <a href="${back}">${onReview ? 'На проверке' : 'Мои тикеты'}</a> / ${esc(t.number)}`;
		$('#t-title').textContent = t.title;
		const fix = Workflow.currentFix(t);
		const tail = onReview && fix ? `Исправил ${Store.user(fix.authorId).name}` : `Автор ${Store.user(t.authorId).name}`;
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
		if (lockedByOther) banners.push(TicketView.banner('info', `Тикет проверяет ${Store.user(t.reviewerId).name}`, 'Принять или вернуть исправление может только тестировщик, взявший тикет на проверку.'));
		if (mine && onReview) banners.push(TicketView.banner('info', 'Проверка закреплена за вами', 'Другие тестировщики не смогут начать проверку этого тикета.'));
		if (t.status === 'На доработке' && t.returnReason) banners.push(TicketView.banner('error', 'Тикет возвращён на доработку', `${Store.user(t.returnReason.authorId).name}: «${t.returnReason.text}»`));
		$('#banners').innerHTML = banners.join('');

		TicketView.fill(t, ctx.project);
	};

	const report = result => {
		notice = { type: 'error', title: result.error, text: '' };
		UI.closeModals();
		render();
		window.scrollTo({ top: 0, behavior: 'smooth' });
	};

	document.addEventListener('click', e => {
		if (e.target.closest('#take-review')) {
			const result = Workflow.takeReview(id);
			if (!result.ok) report(result);
			else {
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

	$('#accept-submit').addEventListener('click', () => {
		const result = Workflow.accept(id, $('#accept-comment').value);
		if (!result.ok) {
			report(result);
			return;
		}
		UI.flash(`Исправление принято. Тикет завершён, релиз ${result.version}`);
		location.href = 'my-tickets.html?tab=review';
	});

	$('#return-submit').addEventListener('click', () => {
		const result = Workflow.returnForRework(id, $('#return-comment').value);
		if (!result.ok) {
			if (result.errors) UI.setFieldError($('#return-field'), result.errors.comment);
			else report(result);
			return;
		}
		UI.flash('Тикет возвращён разработчику на доработку');
		location.href = 'my-tickets.html?tab=review';
	});
	$('#return-comment').addEventListener('input', () => UI.setFieldError($('#return-field'), ''));

	$('#comment-form').addEventListener('submit', e => {
		e.preventDefault();
		const input = $('#comment-input');
		if (!Store.addComment(id, input.value).ok) return;
		input.value = '';
		render();
	});

	render();
}
