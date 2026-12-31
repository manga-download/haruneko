export function ParseCookiesFromHeader(cookies: string): CookieList {
    return cookies
        .split(';')
        .filter(cookie => cookie.includes('='))
        .map(cookie => {
            const index = cookie.indexOf('=');
            return {
                name: cookie.slice(0, index).trim(),
                value: cookie.slice(index + 1).trim()
            };
        })
        .filter(({ name }) => name);
}

export function MergeCookiesIntoHeader(...cookieSets: CookieList[]): string {
    let result: CookieList = [];
    for (const cookieSet of cookieSets) {
        const validCookies = cookieSet.filter(({ name }) => name);
        const overriddenNames = new Set(validCookies.map(({ name }) => name));
        result = result.filter(({ name }) => !overriddenNames.has(name)).concat(validCookies);
    }
    return result.map(({ name, value }) => `${name}=${value}`).join('; ');
}