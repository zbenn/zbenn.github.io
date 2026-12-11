import { access, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import { readPosts } from './posts.mjs';
import { buildPortrait } from './portrait.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = JSON.parse(await readFile(path.join(root, 'content/profile.json'), 'utf8'));
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => entities[char]);

function url(value) {
  if (/^https?:\/\//i.test(value)) return esc(new URL(value).href);
  if (/^assets\/[\w./-]+$/.test(value) && !value.includes('..')) return esc(value);
  throw new Error(`Invalid link or asset path: ${value}`);
}

function externalLink(href, label, title = '') {
  const hint = title ? ` title="${esc(title)}"` : '';
  return `<a href="${url(href)}" target="_blank" rel="noopener noreferrer"${hint}>${label}</a>`;
}

// A single document holds both translations. English is readable without JavaScript.
function copy(en, zh, format = esc) {
  if (!en) return `<span lang="zh-CN">${format(zh)}</span>`;
  if (!zh || en === zh) return `<span lang="en">${format(en)}</span>`;
  return `<span data-copy="en" lang="en">${format(en)}</span><span data-copy="zh" lang="zh-CN">${format(zh)}</span>`;
}

for (const key of ['name', 'nameChinese', 'affiliation', 'email', 'scholarUrl', 'photo', 'siteUrl']) {
  if (!profile[key]?.trim()) throw new Error(`Missing profile field: ${key}`);
}
if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(profile.email)) throw new Error('Invalid email');
if (!profile.photo.startsWith('assets/') || profile.photo.includes('..')) throw new Error('Photo must be in assets/');
await access(path.join(root, profile.photo));

const site = new URL(profile.siteUrl);
if (site.protocol !== 'https:' || !site.pathname.endsWith('/') || site.search || site.hash) {
  throw new Error('siteUrl must be the public HTTPS directory URL ending in /');
}
const chineseName = profile.nameChinese.replace(/\s+/g, '');
const fullName = `${profile.name} (${chineseName})`;
const university = profile.affiliation;
const universityZh = profile.affiliationZh || university;
const photoUrl = new URL(profile.photo, site).href;
const title = `${fullName} | Human Mobility at ${university}`;
const titleZh = `${chineseName}（${profile.name}）| ${universityZh} · 城市出行研究`;
const description = `${fullName} studies generative models, AI for transportation, and everyday travel behavior at ${university}. ${universityZh}${chineseName}研究生成式模型、交通人工智能与居民出行行为。`;
const structuredData = {
  '@context': 'https://schema.org',
  '@type': 'ProfilePage',
  '@id': `${site.href}#profile`,
  url: site.href,
  name: fullName,
  description,
  inLanguage: ['en', 'zh-CN'],
  mainEntity: {
    '@type': 'Person',
    '@id': `${site.href}#person`,
    name: profile.name,
    alternateName: chineseName,
    url: site.href,
    image: photoUrl,
    sameAs: [profile.scholarUrl, profile.githubUrl].filter(Boolean),
    affiliation: { '@type': 'CollegeOrUniversity', name: university, alternateName: universityZh, url: profile.affiliationUrl }
  }
};

const labels = {
  research: ['Research interests', '研究方向'], publications: ['Publications', '论文与专利'],
  news: ['News', '动态'], education: ['Education', '教育经历'],
  projects: ['Research Projects', '科研项目'], internships: ['Internships', '实习经历'],
  awards: ['Honors and Awards', '荣誉与奖励'], service: ['Academic Service', '学术服务'],
  posts: ['Posts', '博客']
};
const emptyStates = {
  news: ['No updates posted yet.', '动态待更新。'],
  education: ['Education details to follow.', '教育经历待补充。'],
  projects: ['Project details to follow.', '科研项目待补充。'],
  internships: ['Internship details to follow.', '实习经历待补充。'],
  awards: ['No awards listed yet.', '荣誉与奖励待更新。'],
  service: ['No service entries listed yet.', '学术服务记录待更新。'],
  posts: ['No posts published yet.', '文章待发布。']
};

function section(id, contents = '') {
  if (!contents && !emptyStates[id]) return '';
  return `<section id="${id}" class="section${contents ? '' : ' is-empty'}" aria-labelledby="${id}-heading">
    <h2 id="${id}-heading">${copy(...labels[id])}</h2>
    ${contents || `<p class="empty-state">${copy(...emptyStates[id])}</p>`}
  </section>`;
}

function parseIsoDate(value) {
  const parts = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
  if (!parts) return null;
  const [, year, month, day] = parts;
  const iso = `${year}-${month || '01'}-${day || '01'}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return null;
  return { date, month, day };
}

const papers = profile.publications.map(paper => {
  if (!paper.title || !paper.authors || !paper.venue || !paper.url) throw new Error('Publication has missing fields');
  const date = paper.publicationDate;
  if (date != null && (typeof date !== 'string' || !parseIsoDate(date))) {
    throw new Error(`Invalid publication date for ${paper.title}: ${date}`);
  }
  const year = paper.year ?? (date ? Number(date.slice(0, 4)) : null);
  if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2200)) {
    throw new Error(`Invalid publication year for ${paper.title}`);
  }
  return { ...paper, year, publicationDate: date ?? String(year ?? '') };
});
papers.sort((a, b) => b.publicationDate.localeCompare(a.publicationDate));

const years = new Map();
const workingPapers = [];
for (const paper of papers) {
  if (paper.kind === 'working-paper') {
    workingPapers.push(paper);
  } else {
    const year = paper.publicationDate.slice(0, 4) || null;
    if (!years.has(year)) years.set(year, []);
    years.get(year).push(paper);
  }
}

function authors(paper, names) {
  const separator = names.includes('、') ? '、' : ', ';
  return names.split(/[,、]/u).map(rawName => {
    const name = rawName.trim();
    const byline = [profile.name, 'B. Chi', chineseName].includes(name) ? `<strong>${esc(name)}</strong>` : esc(name);
    return byline + (paper.coFirstAuthors?.includes(name) ? '<sup aria-describedby="co-first-note">#</sup>' : '');
  }).join(separator);
}

function renderPaper(paper) {
  const [showIn, originalLang, original] = paper.language === 'zh-CN'
    ? ['en', 'zh-CN', paper.titleZh]
    : ['zh', 'en', paper.title];
  const originalTitle = paper.titleZh ? `<p class="original-title" data-copy="${showIn}" lang="${originalLang}">${esc(original)}</p>` : '';
  const resources = [];
  if (paper.pdf) resources.push(externalLink(paper.pdf, '[PDF]'));
  if (paper.code) resources.push(externalLink(paper.code, copy('[code]', '[代码]')));
  const extraLinks = resources.length ? `&nbsp;<span class="paper-resources">${resources.join(' ')}</span>` : '';
  const byline = copy(paper.authors, paper.authorsZh, names => authors(paper, names));
  const citation = [`<cite>${copy(paper.venue, paper.venueZh)}</cite>`];
  if (paper.details) citation.push(copy(paper.details, paper.detailsZh));
  const badgeName = copy(paper.venueShort || paper.venue, paper.venueShortZh);
  const badgeClass = ['conference', 'patent'].includes(paper.kind)
    ? `venue-badge ${paper.kind}-badge`
    : 'venue-badge';
  const badge = `<abbr class="${badgeClass}" title="${esc(paper.venue)}">${badgeName}${paper.year ? ' ' + paper.year : ''}</abbr>`;
  return `<li class="publication"><article>
    <h4>${badge} ${externalLink(paper.url, copy(paper.title, paper.titleZh))}</h4>
    ${originalTitle}
    <p class="pub-meta"><span class="pub-authors">${byline}</span> · <span class="pub-venue">${citation.join(' · ')}</span>${extraLinks}</p>
  </article></li>`;
}

function paperGroup(heading, entries, showHeading = false) {
  return `<div class="paper-group"><h3${showHeading ? '' : ' class="sr-only"'}>${heading}</h3>
    <ul class="paper-list">${entries.map(renderPaper).join('\n')}</ul></div>`;
}
const publicationBlocks = Array.from(years, ([year, entries]) => paperGroup(year ?? copy('Undated', '年份未注明'), entries));
if (workingPapers.length) publicationBlocks.push(paperGroup(copy('Working papers', '工作论文'), workingPapers, true));
if (papers.some(paper => paper.coFirstAuthors?.length)) {
  publicationBlocks.push(`<p id="co-first-note" class="author-note"><strong>#</strong> ${copy('Equal contribution (co-first authors).', '共同第一作者，贡献相同。')}</p>`);
}

function entryText(entry, format = esc) {
  const text = copy(entry.text, entry.textZh, format);
  if (!entry.url) return text;
  if (!entry.linkText && !entry.linkTextZh) return `<a href="${url(entry.url)}">${text}</a>`;
  const label = copy(entry.linkText, entry.linkTextZh);
  return `${text} <a class="entry-source" href="${url(entry.url)}">${label}</a>`;
}

function entryLinks(entry) {
  return (entry.links || []).map(link => externalLink(link.url, copy(link.label, link.labelZh)));
}

// Keep news as plain text with optional emphasis. Source links live in their own field.
const emphasis = new MarkdownIt('zero').enable('emphasis');
function entryDate(value, valueZh, format = 'localized') {
  if (!value) return '';
  const parsed = parseIsoDate(value);
  if (!parsed) return `<span class="entry-date">${copy(value, valueZh)}</span>`;
  const { date, month, day } = parsed;
  const options = { year: 'numeric', month: month ? 'short' : undefined, day: day ? 'numeric' : undefined, timeZone: 'UTC' };
  const label = format === 'year-month'
    ? value.slice(0, 7)
    : copy(date.toLocaleDateString('en-US', options), valueZh || date.toLocaleDateString('zh-CN', options));
  return `<time class="entry-date" datetime="${value}">${label}</time>`;
}

function newsList(entries) {
  const rows = entries.map(entry => {
    const links = entryLinks(entry);
    const sources = links.length ? ` <span class="entry-source">${links.join(' · ')}</span>` : '';
    return `<li><span class="news-icon" aria-hidden="true">📰</span><div>
      ${entryDate(entry.date)}${entryText(entry, value => emphasis.renderInline(value))}${sources}
    </div></li>`;
  });
  return `<ul class="news-list">${rows.join('\n')}</ul>`;
}

const awardCategories = {
  award: ['Award', '奖励'],
  honor: ['Honor', '荣誉'],
  competition: ['Competition', '竞赛获奖']
};

function awardsList(entries) {
  const selectedCount = entries.filter(entry => entry.selected).length;
  const rows = entries.map(entry => {
    const category = entry.category ?? 'award';
    if (!Object.hasOwn(awardCategories, category)) throw new Error(`Unknown award category: ${category}`);
    const badge = `<span class="award-badge ${category}">${copy(...awardCategories[category])}</span>`;
    const date = entryDate(entry.date, entry.dateZh, 'year-month');
    return `<li${entry.selected ? ' class="selected-award"' : ''}>${date}<span>${badge} ${entryText(entry)}</span></li>`;
  });
  const list = `<ul class="timeline" id="award-list">${rows.join('\n')}</ul>`;
  if (!selectedCount || selectedCount === entries.length) return list;
  return `<fieldset class="award-filter">
    <legend class="sr-only">${copy('Awards to display', '选择展示的奖项')}</legend>
    <label><input class="sr-only" type="radio" name="award-view" value="selected" aria-controls="award-list" checked><span>${copy(`Selected (${selectedCount})`, `精选（${selectedCount}）`)}</span></label>
    <label><input class="sr-only" type="radio" name="award-view" value="all" aria-controls="award-list"><span>${copy(`All (${entries.length})`, `全部（${entries.length}）`)}</span></label>
  </fieldset>${list}`;
}

function timeline(key) {
  const entries = profile[key]?.filter(entry => entry.text?.trim() || entry.textZh?.trim());
  if (!entries?.length) return section(key);
  if (key === 'awards') return section(key, awardsList(entries));
  if (key === 'news') {
    entries.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const recent = newsList(entries.slice(0, 3));
    const older = entries.slice(3);
    if (!older.length) return section(key, recent);
    return section(key, `${recent}<details class="earlier-news"><summary>${copy(`Earlier news (${older.length})`, `更早动态（${older.length}）`)}</summary>${newsList(older)}</details>`);
  }
  const items = entries.map(entry => {
    const date = entryDate(entry.date, entry.dateZh);
    const mentors = (entry.mentors || []).map(mentor =>
      `${copy(mentor.role, mentor.roleZh)} ${externalLink(mentor.url, copy(mentor.name, mentor.nameZh))}`
    );
    const content = entryText(entry) + (mentors.length ? ' ' + mentors.join(' · ') : '');
    return `<li>${date}<span>${[content, ...entryLinks(entry)].join(' · ')}</span></li>`;
  });
  return section(key, `<ul class="timeline">${items.join('\n')}</ul>`);
}

const posts = await readPosts(path.join(root, 'content/posts'));
function renderPost(post) {
  const translated = Boolean(post.en && post.zh);
  const versions = ['en', 'zh'].filter(language => post[language]).map(language => {
    const lang = language === 'zh' ? 'zh-CN' : 'en';
    return `<div class="post-body" lang="${lang}"${translated ? ` data-copy="${language}"` : ''}>${post[language].html}</div>`;
  });
  return `<details class="post" id="${post.id}">
    <summary><time datetime="${post.date}">${post.date}</time> <span class="post-title">${copy(post.en?.title, post.zh?.title)}</span></summary>
    ${versions.join('\n')}
    <a class="permalink" href="#${post.id}">${copy('Link to this post', '文章链接')}</a>
  </details>`;
}

const bio = profile.bio.map((paragraph, index) => `<p>${copy(paragraph, profile.bioZh?.[index])}</p>`).join('\n');
const topics = profile.research.map(item => copy(item.title, item.titleZh)).join('<span aria-hidden="true"> · </span>');
const research = profile.research.map(item => `<li><strong>${copy(item.title, item.titleZh)}</strong> · ${copy(item.description, item.descriptionZh)}</li>`).join('\n');

// Brand paths from Simple Icons (CC0). Inline icons also render in offline copies.
const contactPaths = {
  email: 'M3.5 4.5h17A1.5 1.5 0 0 1 22 6v.7l-10 6.5L2 6.7V6a1.5 1.5 0 0 1 1.5-1.5ZM2 8.8l9.45 6.13a1 1 0 0 0 1.1 0L22 8.8v9.2a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18Z',
  scholar: 'M5.242 13.769L0 9.5 12 0l12 9.5-5.242 4.269C17.548 11.249 14.978 9.5 12 9.5c-2.977 0-5.548 1.748-6.758 4.269zM12 10a7 7 0 1 0 0 14 7 7 0 0 0 0-14z',
  github: 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12',
  cv: 'M5 2h9l5 5v15H5V2Zm8 2v5h5l-5-5Zm-5 8v1.5h8V12H8Zm0 4v1.5h6V16H8Z'
};

function contactLink(icon, href, en, zh) {
  const glyph = `<svg aria-hidden="true" focusable="false" width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="${contactPaths[icon]}"/></svg>`;
  const body = `${glyph}<span class="contact-label">${copy(en, zh)}</span>`;
  if (icon === 'email') return `<a href="mailto:${esc(href)}" title="${esc(en)}">${body}</a>`;
  return externalLink(href, body, en);
}

const contactLinks = [
  contactLink('email', profile.email, `Email ${profile.email}`, `发邮件至 ${profile.email}`),
  contactLink('scholar', profile.scholarUrl, 'Google Scholar', '谷歌学术')
];
if (profile.githubUrl) contactLinks.push(contactLink('github', profile.githubUrl, 'GitHub'));
if (profile.cvUrl) contactLinks.push(contactLink('cv', profile.cvUrl, 'Curriculum vitae', '个人简历'));

const navLink = (id, en, zh) => `<a href="#${id}">${copy(en, zh)}</a>`;
const primaryLinks = [
  navLink('about', 'About', '简介'), navLink('research', 'Research', '研究'),
  navLink('news', ...labels.news), navLink('publications', ...labels.publications)
].join('\n');
const recordSections = ['projects', 'education', 'internships', 'awards', 'service'];
const experienceLinks = recordSections.map(id => navLink(id, ...labels[id])).join('\n');
const postsLink = navLink('posts', ...labels.posts);

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title data-zh="${esc(titleZh)}">${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="author" content="${esc(fullName)}">
  <meta name="robots" content="max-image-preview:large">
  <link rel="canonical" href="${esc(site.href)}">
  <link rel="sitemap" type="application/xml" href="${esc(new URL('sitemap.xml', site).href)}">
  <meta property="og:type" content="profile">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(site.href)}">
  <meta property="og:image" content="${esc(photoUrl)}">
  <meta property="og:image:alt" content="${esc(profile.photoAlt)}">
  <script type="application/ld+json">${JSON.stringify(structuredData).replace(/</g, '\\u003c')}</script>
  <link rel="icon" href="assets/avatar-32.png" type="image/png" sizes="32x32">
  <link rel="icon" href="assets/avatar-96.png" type="image/png" sizes="96x96">
  <link rel="stylesheet" href="assets/style.css">
  <link id="dark-styles" rel="stylesheet" href="assets/dark.css" media="screen and (prefers-color-scheme: dark)">
  <script src="assets/preferences.js"></script>
</head>
<body id="top">
  <a class="skip" href="#main">${copy('Skip to content', '跳到正文')}</a>
  <header class="masthead">
    <div class="wrap masthead-inner">
      <span id="nav-title" class="sr-only">${copy('Sections', '栏目')}</span>
      <nav class="site-nav" aria-labelledby="nav-title">
        ${primaryLinks}
        <details class="section-menu experience-menu">
          <summary>${copy('Experience', '学术经历')}</summary>
          <div class="menu-links">${experienceLinks}</div>
        </details>
        ${postsLink}
      </nav>
      <details class="section-menu mobile-menu">
        <summary><span class="menu-icon" aria-hidden="true"></span>${copy('Menu', '目录')}</summary>
        <nav class="menu-links" aria-labelledby="nav-title">${primaryLinks}${experienceLinks}${postsLink}</nav>
      </details>
      <div class="preferences" id="preferences" hidden>
        <div class="language-control" role="group" aria-labelledby="language-label">
          <span class="sr-only" id="language-label">${copy('Language', '语言')}</span>
          <button type="button" lang="en" data-set-lang="en" aria-pressed="true" aria-label="English">EN</button>
          <button type="button" lang="zh-CN" data-set-lang="zh-CN" aria-pressed="false">中文</button>
        </div>
        <label class="theme-control">
          <span class="theme-glyph" aria-hidden="true"></span>
          <span class="sr-only">${copy('Color theme', '外观模式')}</span>
          <select id="theme"><option value="system" data-zh="跟随系统">System</option><option value="light" data-zh="浅色">Light</option><option value="dark" data-zh="深色">Dark</option></select>
        </label>
      </div>
    </div>
  </header>
  <main id="main" class="wrap" tabindex="-1">
    <section id="about" aria-labelledby="name">
      <div class="profile">
        <div class="identity">
        <h1 id="name"><span lang="en" class="name-en">${esc(profile.name)}</span> <span lang="zh-CN" class="name-zh">${esc(chineseName)}</span></h1>
        ${profile.role || profile.roleZh ? `<p class="role">${copy(profile.role, profile.roleZh)}</p>` : ''}
        <p class="affiliation"><a href="${url(profile.affiliationUrl)}">${copy(university, universityZh)}</a></p>
        <address id="contact">${contactLinks.join('\n')}</address>
        </div>
        <div class="portrait"><img src="assets/portrait.webp" width="96" height="96" fetchpriority="high" alt="${esc(profile.photoAlt)}" data-alt-zh="${esc(profile.photoAltZh || profile.photoAlt)}"></div>
      </div>
      <div class="bio">${bio}</div>
      <details id="research" class="research">
        <summary><span class="research-label">${copy(...labels.research)}</span> <span class="topics">${topics}</span></summary>
        <ul class="interests">${research}</ul>
      </details>
    </section>
    ${timeline('news')}
    ${section('publications', publicationBlocks.join('\n'))}
    <div class="academic-record">${recordSections.map(timeline).join('\n')}</div>
    ${section('posts', posts.map(renderPost).join('\n'))}
  </main>
  <footer class="wrap footer"><span>© ${new Date().getUTCFullYear()} ${copy(profile.name, chineseName)}</span><a href="#top">${copy('Back to top', '返回顶部')}</a></footer>
</body>
</html>\n`;

const dist = path.join(root, 'dist');
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${esc(site.href)}</loc></url></urlset>\n`;
await mkdir(dist, { recursive: true });
await cp(path.join(root, 'assets'), path.join(dist, 'assets'), { recursive: true });
await buildPortrait(path.join(root, profile.photo), path.join(dist, 'assets'), profile.iconCrop);
await writeFile(path.join(dist, 'index.html'), html);
await writeFile(path.join(dist, 'sitemap.xml'), sitemap);
if (site.pathname === '/') {
  const oldHomepage = path.join(dist, 'chiben.github.io');
  const redirect = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(fullName)}</title>
  <link rel="canonical" href="${esc(site.href)}">
  <script>location.replace('/' + location.search + location.hash);</script>
  <meta http-equiv="refresh" content="0; url=/">
</head>
<body><a href="/">${esc(profile.name)}’s homepage · <span lang="zh-CN">${esc(chineseName)}的个人主页</span></a></body>
</html>\n`;
  await mkdir(oldHomepage, { recursive: true });
  await writeFile(path.join(oldHomepage, 'index.html'), redirect);
  await writeFile(path.join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${new URL('sitemap.xml', site).href}\n`);
}
await writeFile(path.join(dist, '.nojekyll'), '');
console.log(`Built one bilingual homepage with ${papers.length} publications and ${posts.length} posts.`);
