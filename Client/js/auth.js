const Auth = (() => {
	const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
	const LOGIN_ERROR = 'Неверная почта или пароль';

	const login = async (email, password) => {
		const res = await Api.users.login(String(email || '').trim(), String(password || ''));
		if (!res.ok) {
			if (res.fieldErrors && res.fieldErrors.email) return { ok: false, error: 'Введите корректную почту' };
			return { ok: false, error: res.error || LOGIN_ERROR };
		}
		Api.setProjectId(null);
		return { ok: true };
	};

	const validateRegistration = data => {
		const errors = {};
		const name = String(data.name || '').trim().replace(/\s+/g, ' ');
		const password = String(data.password || '');
		if (name.split(' ').length < 2 || name.length < 3) errors.name = 'Введите имя и фамилию';
		else if (name.length > 100) errors.name = 'Не длиннее 100 символов';
		if (!EMAIL_PATTERN.test(String(data.email || '').trim())) errors.email = 'Введите корректную почту';
		if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) errors.password = 'Не короче 8 символов, с латинскими буквами и цифрами';
		if (!errors.password && password !== data.confirm) errors.confirm = 'Пароли не совпадают';
		else if (errors.password && !data.confirm) errors.confirm = 'Повторите пароль';
		return errors;
	};

	const register = async data => {
		const errors = validateRegistration(data);
		if (Object.keys(errors).length) return { ok: false, errors };
		const fullName = String(data.name || '').trim().replace(/\s+/g, ' ');
		const email = String(data.email || '').trim();
		const password = String(data.password || '');

		const res = await Api.users.register(fullName, email, password);
		if (!res.ok) {
			if (res.status === 409) {
				return { ok: false, errors: { email: 'Аккаунт с такой почтой уже существует' } };
			}
			if (res.fieldErrors) {
				const mapped = {};
				if (res.fieldErrors.fullName) mapped.name = res.fieldErrors.fullName;
				if (res.fieldErrors.email) mapped.email = res.fieldErrors.email;
				if (res.fieldErrors.password) mapped.password = res.fieldErrors.password;
				if (Object.keys(mapped).length) return { ok: false, errors: mapped };
			}
			return { ok: false, errors: { email: res.error || 'Не удалось создать аккаунт' } };
		}

		Api.setProjectId(null);
		return { ok: true, user: { name: fullName, email } };
	};

	const logout = async () => {
		await Api.users.logout();
		Api.setProjectId(null);
	};

	return { login, register, logout };
})();
