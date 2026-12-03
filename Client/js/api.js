const Api = (() => {
	const SESSION_KEY = 'kontur.session.v2';
	const isLocalApiOrigin = location.protocol === 'http:' || location.protocol === 'https:';
	const isLoopbackHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
	const baseUrl = isLocalApiOrigin && (location.port === '5151' || (isLoopbackHost && location.port === '7163'))
		? ''
		: (isLocalApiOrigin && isLoopbackHost ? `http://${location.hostname}:5151` : 'http://localhost:5151');

	const ROLE_TO_UI = { Lead: 'manager', Developer: 'developer', Tester: 'tester' };
	const ROLE_TO_API = { manager: 'Lead', developer: 'Developer', tester: 'Tester' };
	const MEMBER_STATUS_TO_UI = { Invited: 'invited', Active: 'active', Removed: 'removed' };
	const TICKET_STATUS_TO_UI = {
		OnReview: 'На рассмотрении',
		InPool: 'В общем списке',
		Assigned: 'Назначен',
		InProgress: 'В работе',
		Paused: 'Приостановлен',
		OnCheck: 'На проверке',
		Rework: 'На доработке',
		Done: 'Завершён'
	};
	const TICKET_STATUS_TO_API = Object.fromEntries(
		Object.entries(TICKET_STATUS_TO_UI).map(([k, v]) => [v, k])
	);
	const PRIORITY_TO_UI = { Low: 'Низкий', Medium: 'Средний', High: 'Высокий' };
	const PRIORITY_TO_API = { 'Низкий': 'Low', 'Средний': 'Medium', 'Высокий': 'High' };
	const FIX_DECISION_TO_UI = { Pending: null, Accepted: 'accepted', Returned: 'returned' };
	const DEADLINE_DECISION_TO_UI = {
		Pending: 'open',
		Approved: 'agreed',
		Rejected: 'rejected',
		CounterOffered: 'custom'
	};
	const DEADLINE_DECISION_TO_API = {
		agree: 'Approved',
		refuse: 'Rejected',
		custom: 'CounterOffered'
	};

	const MAP = {
		roleToUi: v => ROLE_TO_UI[v] || null,
		roleToApi: v => ROLE_TO_API[v] || v,
		memberStatusToUi: v => MEMBER_STATUS_TO_UI[v] || String(v || '').toLowerCase(),
		ticketStatusToUi: v => TICKET_STATUS_TO_UI[v] || v,
		ticketStatusToApi: v => TICKET_STATUS_TO_API[v] || v,
		priorityToUi: v => PRIORITY_TO_UI[v] || v,
		priorityToApi: v => PRIORITY_TO_API[v] || v,
		fixDecisionToUi: v => (v in FIX_DECISION_TO_UI ? FIX_DECISION_TO_UI[v] : null),
		deadlineDecisionToUi: v => DEADLINE_DECISION_TO_UI[v] || 'open',
		deadlineDecisionToApi: v => DEADLINE_DECISION_TO_API[v] || v
	};

	const getSession = () => {
		try {
			return JSON.parse(localStorage.getItem(SESSION_KEY) || '{"projectId":null}');
		} catch {
			return { projectId: null };
		}
	};
	const setProjectId = id => {
		const next = { ...getSession(), projectId: id || null };
		localStorage.setItem(SESSION_KEY, JSON.stringify(next));
	};
	const getProjectId = () => getSession().projectId || null;

	const parseErrorBody = async response => {
		const contentType = response.headers.get('content-type') || '';
		const text = await response.text();
		if (!text) return { error: `Ошибка сервера (${response.status})`, fieldErrors: null };

		if (contentType.includes('application/json') || text.startsWith('{') || text.startsWith('"')) {
			try {
				const data = JSON.parse(text);
				if (typeof data === 'string') return { error: data, fieldErrors: null };
				if (data && typeof data === 'object') {
					if (data.title && !data.errors) return { error: data.title, fieldErrors: null };
					const source = data.errors && typeof data.errors === 'object' ? data.errors : data;
					const fieldErrors = {};
					Object.keys(source).forEach(k => {
						const key = k ? k.charAt(0).toLowerCase() + k.slice(1) : 'general';
						const val = source[k];
						fieldErrors[key] = Array.isArray(val) ? val[0] : String(val);
					});
					const first = Object.values(fieldErrors)[0] || data.title || `Ошибка запроса (${response.status})`;
					return { error: first, fieldErrors };
				}
			} catch {
				// fallback to plain text below
			}
		}
		return { error: text, fieldErrors: null };
	};

	const request = async (path, options = {}) => {
		const { method = 'GET', body, formData, skipAuthRedirect = false } = options;
		const headers = {};
		const fetchOptions = {
			method,
			credentials: 'include',
			headers
		};

		if (formData) {
			fetchOptions.body = formData;
		} else if (body !== undefined) {
			headers['Content-Type'] = 'application/json';
			fetchOptions.body = JSON.stringify(body);
		}

		const response = await fetch(`${baseUrl}${path}`, fetchOptions);
		if (response.status === 401) {
			if (!skipAuthRedirect && !location.pathname.endsWith('/login.html')) {
				location.replace('login.html');
			}
			return { ok: false, status: 401, error: 'Требуется авторизация', fieldErrors: null };
		}

		if (!response.ok) {
			const parsed = await parseErrorBody(response);
			return { ok: false, status: response.status, error: parsed.error, fieldErrors: parsed.fieldErrors };
		}

		if (response.status === 204) return { ok: true, status: 204, data: null };
		const ct = response.headers.get('content-type') || '';
		const raw = await response.text();
		if (!raw) return { ok: true, status: response.status, data: null };
		if (ct.includes('application/json') || raw.startsWith('{') || raw.startsWith('[') || raw.startsWith('"')) {
			try {
				return { ok: true, status: response.status, data: JSON.parse(raw) };
			} catch {
				return { ok: true, status: response.status, data: raw };
			}
		}
		return { ok: true, status: response.status, data: raw };
	};

	const get = (path, opts) => request(path, { ...opts, method: 'GET' });
	const post = (path, body, opts) => request(path, { ...opts, method: 'POST', body });
	const put = (path, body, opts) => request(path, { ...opts, method: 'PUT', body });
	const del = (path, body, opts) => request(path, { ...opts, method: 'DELETE', body });
	const upload = (path, formData, opts) => request(path, { ...opts, method: 'POST', formData });

	const normalizeUser = u => (u ? { id: u.id, name: u.fullName, fullName: u.fullName, email: u.email } : null);

	const normalizeProject = p => ({
		id: p.id,
		code: p.code,
		name: p.name,
		description: p.description || '',
		repo: p.repositoryUrl,
		repositoryUrl: p.repositoryUrl,
		ownerId: p.ownerId,
		ownerName: p.ownerName,
		role: MAP.roleToUi(p.role),
		isOwner: Boolean(p.isOwner),
		membersCount: p.membersCount,
		openTickets: p.openTicketsCount,
		openTicketsCount: p.openTicketsCount
	});

	const normalizeMember = m => ({
		id: m.id,
		memberId: m.id,
		userId: m.userId,
		name: m.fullName,
		fullName: m.fullName,
		email: m.email,
		role: MAP.roleToUi(m.role),
		status: MAP.memberStatusToUi(m.status),
		isOwner: Boolean(m.isOwner)
	});

	const normalizeNotification = n => ({
		id: n.id,
		text: n.text,
		at: n.createdAt,
		createdAt: n.createdAt,
		read: Boolean(n.isRead),
		isRead: Boolean(n.isRead),
		link: null,
		projectId: null
	});

	const attachmentNameFromPath = filePath => {
		const clean = String(filePath || '').split('/').pop().split('\\').pop();
		const match = clean.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_(.+)$/i);
		return match ? match[1] : clean;
	};

	const attachmentDownloadUrl = filePath => {
		const raw = String(filePath || '').trim();
		if (!raw) return '';
		if (/^https?:\/\//i.test(raw)) return raw;
		const normalized = raw.replace(/\\/g, '/').replace(/^\/+/, '');
		return `${baseUrl}/${normalized}`;
	};

	const normalizeAttachment = a => ({
		id: a.id,
		name: attachmentNameFromPath(a.filePath),
		filePath: a.filePath,
		url: attachmentDownloadUrl(a.filePath),
		size: a.size,
		type: a.type === 'Image' ? 'image/*' : a.type === 'Video' ? 'video/*' : 'application/octet-stream',
		rawType: a.type,
		uploadedById: a.uploadedById,
		uploadedByName: a.uploadedByName
	});

	const normalizeTicketShort = t => ({
		id: t.id,
		rawNumber: t.number,
		number: t.formattedNumber,
		title: t.title,
		status: MAP.ticketStatusToUi(t.status),
		rawStatus: t.status,
		priority: MAP.priorityToUi(t.priority),
		rawPriority: t.priority,
		startAt: t.plannedStart,
		dueAt: t.deadline,
		createdAt: t.createdAt,
		projectId: t.projectId,
		projectCode: t.projectCode,
		assigneeId: t.assigneeId,
		assigneeName: t.assigneeName,
		authorId: t.authorId,
		authorName: t.authorName,
		reviewerId: t.verifierId,
		verifierId: t.verifierId,
		verifierName: t.verifierName,
		commentsCount: t.commentsCount,
		attachmentsCount: t.attachmentsCount
	});

	const normalizeTicketDetails = t => {
		const fixes = (t.fixes || []).map(f => ({
			id: f.id,
			result: f.result,
			links: f.commitLinks || [],
			version: f.releaseVersion,
			createdAt: f.createdAt,
			reviewComment: f.checkComment || '',
			decision: MAP.fixDecisionToUi(f.decision),
			rawDecision: f.decision,
			authorId: f.authorId,
			authorName: f.authorName
		}));
		const moveRequests = (t.deadlineChangeRequests || []).map(r => ({
			id: r.id,
			requestedDueAt: r.newDate,
			reason: r.reason,
			counterDate: r.counterDate,
			createdAt: r.createdAt,
			status: MAP.deadlineDecisionToUi(r.decision),
			rawDecision: r.decision,
			authorId: r.authorId,
			authorName: r.authorName,
			resolvedById: r.resolvedById,
			resolvedByName: r.resolvedByName
		}));
		const latestReturned = [...fixes].reverse().find(f => f.decision === 'returned' && f.reviewComment);
		return {
			id: t.id,
			rawNumber: t.number,
			number: t.formattedNumber,
			title: t.title,
			description: t.description,
			steps: t.steps,
			expected: t.expectedResult || '',
			actual: t.actualResult || '',
			priority: MAP.priorityToUi(t.priority),
			rawPriority: t.priority,
			status: MAP.ticketStatusToUi(t.status),
			rawStatus: t.status,
			startAt: t.plannedStart,
			dueAt: t.deadline,
			createdAt: t.createdAt,
			projectId: t.projectId,
			projectCode: t.projectCode,
			projectName: t.projectName,
			releaseId: t.releaseId,
			releaseVersion: t.releaseVersion,
			authorId: t.authorId,
			authorName: t.authorName,
			reviewerId: t.verifierId,
			verifierId: t.verifierId,
			verifierName: t.verifierName,
			assigneeId: t.assigneeId,
			assigneeName: t.assigneeName,
			takenAt: t.takenAt,
			comments: (t.comments || []).map(c => ({
				id: c.id,
				text: c.text,
				createdAt: c.createdAt,
				authorId: c.authorId,
				authorName: c.authorName
			})),
			history: (t.historyEntries || []).map(h => ({
				id: h.id,
				text: h.text,
				at: h.createdAt,
				authorId: h.authorId,
				authorName: h.authorName
			})),
			fixes,
			moveRequests,
			returnReason: latestReturned ? { text: latestReturned.reviewComment, authorName: t.verifierName || 'Тестировщик', at: latestReturned.createdAt } : null,
			attachments: (t.attachments || []).map(normalizeAttachment)
		};
	};

	const users = {
		register: (fullName, email, password) => post('/users/Register', { fullName, email, password }, { skipAuthRedirect: true }),
		login: (email, password) => post('/users/Login', { email, password }, { skipAuthRedirect: true }),
		logout: () => post('/users/Logout', undefined, { skipAuthRedirect: true }),
		me: opts => get('/users/me', opts)
	};

	const projects = {
		list: () => get('/projects'),
		getById: id => get(`/projects/${id}`),
		create: data => post('/projects', data),
		edit: (id, data) => put(`/projects/${id}`, data),
		remove: (id, confirmName) => del(`/projects/${id}`, { confirmName }),
		invite: (id, email) => post(`/projects/${id}/invite`, { email }),
		join: code => post('/projects/join', { code }),
		members: id => get(`/projects/${id}/members`),
		setRole: (projectId, memberId, role) => put(`/projects/${projectId}/members/${memberId}/role`, { role: MAP.roleToApi(role) }),
		removeMember: (projectId, memberId) => del(`/projects/${projectId}/members/${memberId}`)
	};

	const tickets = {
		byProject: (projectId, params = {}) => {
			const qs = new URLSearchParams();
			if (params.status) qs.set('status', params.status);
			if (params.priority) qs.set('priority', params.priority);
			if (params.assigneeId) qs.set('assigneeId', params.assigneeId);
			if (params.search) qs.set('search', params.search);
			const suffix = qs.toString() ? `?${qs.toString()}` : '';
			return get(`/tickets/project/${projectId}${suffix}`);
		},
		my: () => get('/tickets/my'),
		getById: id => get(`/tickets/${id}`),
		create: data => post('/tickets', data),
		edit: (id, data) => put(`/tickets/${id}`, data),
		remove: id => del(`/tickets/${id}`),
		assign: (id, developerId) => post(`/tickets/${id}/assign`, { developerId }),
		sendToPool: id => post(`/tickets/${id}/pool`),
		take: id => post(`/tickets/${id}/take`),
		startWork: id => post(`/tickets/${id}/start`),
		pause: id => post(`/tickets/${id}/pause`),
		submitFix: (id, data) => post(`/tickets/${id}/fix`, data),
		takeForCheck: id => post(`/tickets/${id}/check`),
		accept: (id, comment) => post(`/tickets/${id}/accept`, { comment: comment || null }),
		returnFix: (id, comment) => post(`/tickets/${id}/return`, { comment }),
		requestDeadline: (id, newDate, reason) => post(`/tickets/${id}/deadline`, { newDate, reason }),
		resolveDeadline: (id, requestId, decision, counterDate = null) =>
			put(`/tickets/${id}/deadline/${requestId}`, { decision: MAP.deadlineDecisionToApi(decision), counterDate }),
		addComment: (id, text) => post(`/tickets/${id}/comments`, { text }),
		uploadAttachment: (id, file) => {
			const fd = new FormData();
			fd.append('file', file);
			return upload(`/tickets/${id}/attachments`, fd);
		}
	};

	const notifications = {
		list: () => get('/notifications'),
		markRead: id => put(`/notifications/${id}/read`),
		markAllRead: () => put('/notifications/read-all')
	};

	return {
		baseUrl,
		MAP,
		getProjectId,
		setProjectId,
		request,
		get,
		post,
		put,
		del,
		upload,
		normalizeUser,
		normalizeProject,
		normalizeMember,
		normalizeNotification,
		normalizeAttachment,
		normalizeTicketShort,
		normalizeTicketDetails,
		users,
		projects,
		tickets,
		notifications
	};
})();
