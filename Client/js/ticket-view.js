const TicketView = (() => {
	const { esc, icon } = UI;

	const priorityChip = priority => {
		const cls = priority === 'Высокий' ? 'chip-danger' : priority === 'Средний' ? 'chip-warn' : 'chip-neutral';
		return `<span class="chip ${cls}">${esc(priority)} приоритет</span>`;
	};

	const fileHtml = f => {
		const action = f.url
			? `<a class="act" href="${esc(f.url)}" download="${esc(f.name)}" target="_blank" rel="noopener noreferrer" aria-label="Скачать">${icon('download')}</a>`
			: `<button class="act" type="button" aria-label="Скачать">${icon('download')}</button>`;
		return `<div class="file"><span class="ico">${icon(String(f.type).startsWith('image/') ? 'img' : 'file')}</span><div><b>${esc(f.name)}</b><small>${UI.fmtSize(f.size)} · Файл загружен</small></div>${action}</div>`;
	};

	const main = (t, canAttach = false) => {
		const files = t.attachments.length ? `<div class="stack" style="gap:10px">${t.attachments.map(fileHtml).join('')}</div>` : '<p class="comment-empty" style="margin:0">Вложений нет</p>';
		const head = canAttach
			? `<div class="card-head-row" style="margin-top:22px;padding-top:20px;border-top:1px solid var(--border)"><label style="font-size:13px;font-weight:600">Вложения</label><button class="btn btn-sm" id="attach-btn" type="button">${icon('clip')}Прикрепить файлы</button><input type="file" id="attach-input" multiple hidden></div>`
			: '<div class="attach-title">Вложения</div>';
		return `<div class="badges">${UI.statusChip(t.status)}${priorityChip(t.priority)}</div>
			<h3 class="sec">Описание</h3>
			<p class="desc">${esc(t.description)}</p>
			<div class="two-col">
				<div><b class="t">Шаги воспроизведения</b>${esc(t.steps).replace(/\n/g, '<br>')}</div>
				<div><div class="kv">Ожидаемый результат</div><div class="kv-v">${esc(t.expected) || '—'}</div><div class="kv">Фактический результат</div><div class="kv-v" style="margin:0">${esc(t.actual) || '—'}</div></div>
			</div>
			${head}${files}<div id="attach-errors"></div>`;
	};

	const fix = t => {
		const f = t.fixes[t.fixes.length - 1];
		if (!f) return '';
		const links = f.links.map(l => `<a href="${esc(l)}" target="_blank" rel="noopener noreferrer">${esc(l)}</a>`).join('');
		const decision = f.decision
			? `<div class="decision"><div class="kv">Решение тестировщика</div><div class="kv-v">${f.decision === 'accepted' ? 'Принято' : 'Возвращено на доработку'}</div>${f.reviewComment ? `<div class="kv" style="margin-top:14px">Комментарий проверки</div><div class="kv-v">${esc(f.reviewComment)}</div>` : ''}</div>`
			: '';
		const attempts = t.fixes.length > 1 ? `<p class="hist" style="margin:0 0 16px">Исправление №${t.fixes.length}. Предыдущие попытки сохранены в истории.</p>` : '';
		return `<h3 class="sec">Исправление</h3>${attempts}
			<div class="kv">Результат работы</div><div class="kv-v">${esc(f.result)}</div>
			<div class="kv">Ссылки на коммиты/MR</div><div class="kv-v fix-links">${links}</div>
			<div class="kv">Версия релиза</div><div class="kv-v">${esc(f.version)}</div>
			<div class="kv">Исправил</div><div class="kv-v">${esc(f.authorName)} · ${UI.fmtFull(f.createdAt)}</div>${decision}`;
	};

	const props = (t, project) => {
		const assigneeName = t.assigneeId ? (t.assigneeName || 'Не назначен') : 'Не назначен';
		const reviewer = t.verifierName ? `<div class="kv">Проверяет</div><div class="kv-v">${esc(t.verifierName)}</div>` : '';
		const release = t.releaseVersion ? `<div class="kv">Релиз</div><div class="kv-v">${esc(t.releaseVersion)}</div>` : '';
		return `<h2>Свойства</h2>
			<div class="kv">Проект</div><div class="kv-v">${esc(project.name)}</div>
			<div class="kv">Автор</div><div class="kv-v">${esc(t.authorName)} · Тестировщик</div>
			<div class="kv">Исполнитель</div><div class="kv-v">${esc(assigneeName)}</div>${reviewer}
			<div class="kv">Руководитель</div><div class="kv-v">${esc(project.ownerName)}</div>${release}
			<div class="sep"></div>
			<div class="kv">Создан</div><div class="kv-v">${UI.fmtFull(t.createdAt)}</div>
			<div class="kv">Плановое начало</div><div class="kv-v">${UI.fmtFull(t.startAt)}</div>
			<div class="kv">Срок выполнения</div><div class="kv-v" style="margin:0">${UI.fmtFull(t.dueAt)}</div>`;
	};

	const history = t => {
		const list = [...(t.history || [])].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
		return list.map(h => `<div class="hist" style="margin-bottom:10px">${UI.fmtShort(h.at)} · ${esc(h.text)}</div>`).join('');
	};

	const comments = t => {
		const list = [...(t.comments || [])].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
		return {
			title: `Комментарии · ${list.length}`,
			html: list.length
				? list.map(c => `<div class="comment"><span class="avatar">${UI.initials(c.authorName)}</span><div><b>${esc(c.authorName)}</b><time>${UI.fmtShort(c.createdAt)}</time><p>${esc(c.text)}</p></div></div>`).join('')
				: '<p class="comment-empty">Комментариев пока нет</p>'
		};
	};

	const banner = (type, title, text) => `<div class="alert alert-${type}">${icon(type === 'success' ? 'check' : type === 'error' ? 'alert' : 'info')}<div><b>${esc(title)}</b>${esc(text)}</div></div>`;

	const fill = (t, project, options = {}) => {
		const $ = UI.$;
		$('#t-main').innerHTML = main(t, options.canAttach);
		const fixHtml = fix(t);
		$('#t-fix').classList.toggle('hidden', !fixHtml);
		$('#t-fix').innerHTML = fixHtml;
		$('#t-props').innerHTML = props(t, project);
		$('#t-history').innerHTML = history(t);
		const c = comments(t);
		$('#comments-title').textContent = c.title;
		$('#comments').innerHTML = c.html;
	};

	return { fill, banner, priorityChip, fix, history, props, main, comments };
})();
