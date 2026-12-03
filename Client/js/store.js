const Store = (() => {
	const ROLES = { manager: 'Руководитель', developer: 'Разработчик', tester: 'Тестировщик' };
	const PRIORITIES = ['Низкий', 'Средний', 'Высокий'];
	const MAX_FILE_SIZE = 20 * 1024 * 1024;
	const DOC_EXTENSIONS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'log', 'csv', 'md', 'rtf', 'odt', 'ods', 'json'];
	const REPO_PATTERN = /^https:\/\/(www\.)?(github\.com|gitlab\.com|bitbucket\.org)\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?(\.git)?\/?$/;

	const pad = n => String(n).padStart(2, '0');
	const toLocalIso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

	const checkRepository = url => {
		const value = String(url || '').trim();
		return REPO_PATTERN.test(value) ? { ok: true } : { ok: false };
	};
	const repoLabel = url => {
		const parts = String(url || '').replace(/\.git$/, '').replace(/\/$/, '').split('/');
		return parts.length >= 2 ? `${parts[parts.length - 2]}/${parts[parts.length - 1]}` : '';
	};

	const validateFile = file => {
		const ext = String(file.name).split('.').pop().toLowerCase();
		const typeOk = String(file.type).startsWith('image/') || String(file.type).startsWith('video/') || DOC_EXTENSIONS.includes(ext);
		if (!typeOk) return 'Допустимы изображения, документы и видео.';
		if (!file.size) return 'Файл пуст. Выберите непустой файл.';
		if (file.size > MAX_FILE_SIZE) return `Размер ${Math.ceil(file.size / 1048576)} МБ превышает ограничение 20 МБ. Удалите файл или выберите другой.`;
		return null;
	};

	return { ROLES, PRIORITIES, MAX_FILE_SIZE, toLocalIso, repoLabel, checkRepository, validateFile };
})();
