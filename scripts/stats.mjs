// Draws assets/stats-dark.svg and assets/stats-light.svg from the GitHub API. No packages needed.
import { readFile, writeFile } from 'node:fs/promises';

const LOGIN = 'KevinSiddhpura';
const glyphs = JSON.parse(await readFile(new URL('./glyphs.json', import.meta.url)));

async function query(text) {
	const res = await fetch('https://api.github.com/graphql', {
		method: 'POST',
		headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'content-type': 'application/json' },
		body: JSON.stringify({ query: text }),
	});
	const body = await res.json();
	if (!res.ok || body.errors) throw new Error(JSON.stringify(body.errors ?? body));
	return body.data.user;
}

async function load() {
	if (process.env.STATS_FILE) return JSON.parse(await readFile(process.env.STATS_FILE));
	const user = await query(`{ user(login: "${LOGIN}") {
		createdAt
		contributionsCollection { contributionCalendar { totalContributions } }
		repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
			totalCount
			nodes { languages(first: 20) { edges { size node { name } } } }
		}
	} }`);
	const first = new Date(user.createdAt).getUTCFullYear();
	const now = new Date().getUTCFullYear();
	const years = Array.from({ length: now - first + 1 }, (_, i) => first + i);
	const all = await query(`{ user(login: "${LOGIN}") { ${years.map((y) =>
		`y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { contributionCalendar { totalContributions } }`).join(' ')} } }`);
	const languages = {};
	for (const repo of user.repositories.nodes)
		for (const { size, node } of repo.languages.edges) {
			const name = node.name === 'Jupyter Notebook' ? 'Notebooks' : node.name;
			languages[name] = (languages[name] ?? 0) + size;
		}
	return {
		year: user.contributionsCollection.contributionCalendar.totalContributions,
		total: Object.values(all).reduce((sum, y) => sum + y.contributionCalendar.totalContributions, 0),
		since: first,
		repos: user.repositories.totalCount,
		languages,
	};
}

// Text is drawn as shapes, so it looks the same on every computer.
function text(font, value, x, y, size, fill) {
	let out = '';
	for (const ch of String(value)) {
		const [width, d] = glyphs[font][ch] ?? glyphs[font]['?'];
		if (d) out += `<path transform="translate(${x.toFixed(1)} ${y}) scale(${size / 1000})" d="${d}"/>`;
		x += (width * size) / 1000;
	}
	return { svg: `<g fill="${fill}">${out}</g>`, end: x };
}

const escape = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function draw(stats, t) {
	const n = (v) => v.toLocaleString('en-US');
	const sorted = Object.entries(stats.languages).sort((a, b) => b[1] - a[1]);
	const sum = sorted.reduce((s, [, v]) => s + v, 0) || 1;
	const top = sorted.slice(0, 4);
	const rest = sorted.slice(4).reduce((s, [, v]) => s + v, 0);
	if (rest) top.push(['Other', rest]);
	const parts = [];
	const facts = [
		[n(stats.year), 'contributions in the last year'],
		[n(stats.total), `contributions since ${stats.since}`],
		[n(stats.repos), 'public repositories'],
	];
	facts.forEach(([value, label], i) => {
		const x = 56 + [0, 420, 800][i];
		parts.push(text('bold', value, x, 104, 64, t.ink).svg, text('text', label, x, 142, 25, t.quiet).svg);
	});
	// A row of 40 squares, shared out between the languages.
	const cells = 40, step = 27.2;
	const share = top.map(([, v]) => Math.max(1, Math.round((v / sum) * cells)));
	share[0] += cells - share.reduce((a, b) => a + b, 0);
	let at = 0;
	let x = 56;
	top.forEach(([name, value], i) => {
		for (let k = 0; k < share[i]; k++, at++) parts.push(`<rect x="${(56 + at * step).toFixed(1)}" y="186" width="22" height="22" fill="${t.set[i]}"/>`);
		const pct = (value / sum) * 100;
		parts.push(`<rect x="${x.toFixed(1)}" y="237" width="16" height="16" fill="${t.set[i]}"/>`);
		const label = text('text', `${name} ${pct < 1 ? '<1' : Math.round(pct)}%`, x + 25, 253, 24, t.ink);
		parts.push(label.svg);
		x = label.end + 44;
	});
	const alt = `${facts.map((f) => f.join(' ')).join(', ')}. Languages: ${top.map(([l]) => l).join(', ')}.`;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 296" role="img" aria-label="${escape(alt)}"><rect x=".75" y=".75" width="1198.5" height="294.5" rx="13.5" fill="${t.bg}" stroke="${t.edge}" stroke-width="1.5"/>${parts.join('')}</svg>\n`;
}

const stats = await load();
await writeFile('assets/stats-dark.svg', draw(stats, { bg: '#121316', edge: '#30363d', ink: '#f2f1ee', quiet: '#a6a5a2', set: ['#74aaff', '#ff9a52', '#3fb950', '#b18cff', '#45cbe0', '#6e7681'] }));
await writeFile('assets/stats-light.svg', draw(stats, { bg: '#f6f7f9', edge: '#d1d9e0', ink: '#17181c', quiet: '#565b66', set: ['#2563c9', '#f07f2e', '#1a7f37', '#8250df', '#0e8a9e', '#8c959f'] }));
console.log(stats);
