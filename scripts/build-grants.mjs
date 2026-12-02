#!/usr/bin/env node
/* =========================================================================
   Build /grants/<round> pages from content/grants/<round>/*.md.

   Usage:  node scripts/build-grants.mjs

   Writes grants/index.html (every round, newest first; intro copy from
   content/grants/index.md) and one grants/<round>.html per round folder.

   One folder per grant round (e.g. content/grants/2026-fall/). Each round
   page shows every application as one self-contained "slide": readable as a
   stack of cards on a phone, and steppable one at a time in Present mode
   (fullscreen, arrow keys or a clicker) on a projector. See grants.js.

   _round.md frontmatter:
     title: Fall 2026 Grant Applications   (required)
     blurb: one-liner                       (required; lede + meta description)
     budget: 6000                           (optional; shown beside the total)
     status: Under review                   (optional; default for every app)
     decision: Awards will be announced…    (optional; line under the totals)
     noindex: true                          (optional; keep out of search)

   <slug>.md frontmatter, one per application:
     title: Bluetooth keyboards             (required)
     amount: 200                            (required; dollars requested)
     submitted_by: Name                     (required)
     summary: one or two sentences          (required; the slide text)
     role: Teacher | Staff | Parent …       (optional; the primary contact's role)
     for: Mr. Dizon                         (optional; primary contact, when someone
                                             else filed it. Gets the role, not submitter)
     area: Grade 3                          (optional; subject/area/grade)
     submitted: 2026-11-06                  (optional; shown as "Nov 6")
     timetable: When funding is needed      (optional)
     status: Funded                         (optional; overrides the round's)
     awarded: 150                           (optional; dollars awarded)
     image: 2026-fall/sink.jpg              (optional; relative to assets/grants/)
     image_alt: A portable sink…            (required when image is set)
     image_credit: X, CC BY 2.0             (optional; needed for CC-licensed photos.
                                             Listed once at the page bottom, not on slides)
     image_credit_url: https://…            (optional; the source/license page)

   Body = the full application in markdown, behind "Read the full
   application". Contact emails and phone numbers stay in the form sheet and
   never go in these files.
   ========================================================================= */
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc, renderMd, parseFrontmatter } from './lib/md.mjs';
import { head, topbar, footer } from './lib/chrome.mjs';
import config from '../site.config.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = process.env.GRANTS_CONTENT_DIR || join(ROOT, 'content', 'grants');
const OUT = process.env.GRANTS_OUT_DIR || join(ROOT, 'grants');
const ASSETS = join(ROOT, 'assets', 'grants');
const SITE = config.site.origin;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fail(msg) { console.error('build-grants: ' + msg); process.exit(1); }

// An empty "key:" parses as an empty list; treat that as "not set".
function str(v) { return v === undefined || Array.isArray(v) ? '' : String(v); }
function money(n) { return '$' + Number(n).toLocaleString('en-US'); }
function shortDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? MONTHS[Number(m[2]) - 1] + ' ' + Number(m[3]) : iso;
}

/* ---------- load ---------- */
function loadRound(dir) {
  const slug = dir;
  const path = join(CONTENT, dir);
  const roundFile = join(path, '_round.md');
  if (!existsSync(roundFile)) fail(dir + ': missing _round.md');
  const r = parseFrontmatter(readFileSync(roundFile, 'utf8'), dir + '/_round.md', fail).data;
  ['title', 'blurb'].forEach(function (k) { if (!str(r[k])) fail(dir + '/_round.md: missing "' + k + '"'); });

  const apps = readdirSync(path).filter(function (f) { return f.endsWith('.md') && f !== '_round.md'; }).map(function (f) {
    const name = dir + '/' + f;
    const parsed = parseFrontmatter(readFileSync(join(path, f), 'utf8'), name, fail);
    const d = parsed.data;
    ['title', 'submitted_by', 'summary'].forEach(function (k) { if (!str(d[k])) fail(name + ': missing "' + k + '"'); });
    if (typeof d.amount !== 'number') fail(name + ': "amount" must be a number of dollars');
    if (str(d.awarded) && typeof d.awarded !== 'number') fail(name + ': "awarded" must be a number of dollars');
    const image = str(d.image);
    if (image && !str(d.image_alt)) fail(name + ': "image" needs "image_alt"');
    if (/[\w.+-]+@[\w-]+\.[a-z]{2,}|\(?\d{3}\)?[\s.-]*\d{3}-\d{4}/i.test(parsed.body + JSON.stringify(d))) {
      fail(name + ': looks like it contains an email address or phone number; keep contact details out of the site');
    }
    let hasImage = false;
    if (image) {
      hasImage = existsSync(join(ASSETS, image));
      if (!hasImage) console.warn('build-grants: ' + name + ': image missing, skipped: ' + image);
    }
    return {
      slug: f.replace(/\.md$/, ''),
      title: d.title, amount: d.amount, submitted_by: d.submitted_by, summary: d.summary,
      role: str(d.role), for: str(d.for), area: str(d.area), submitted: str(d.submitted),
      timetable: str(d.timetable), status: str(d.status) || str(r.status),
      awarded: typeof d.awarded === 'number' ? d.awarded : null,
      image: hasImage ? '/assets/grants/' + image : '', image_alt: str(d.image_alt),
      image_credit: str(d.image_credit), image_credit_url: str(d.image_credit_url),
      body: parsed.body,
    };
  });
  if (!apps.length) fail(dir + ': no applications');
  apps.sort(function (a, b) { return a.submitted.localeCompare(b.submitted) || a.title.localeCompare(b.title); });
  return {
    slug, apps,
    title: r.title, blurb: r.blurb,
    budget: typeof r.budget === 'number' ? r.budget : null,
    decision: str(r.decision), noindex: r.noindex === true,
  };
}

/* ---------- pieces ---------- */
function statusPill(app) {
  if (!app.status) return '';
  const key = app.status.toLowerCase().replace(/[^a-z]+/g, '-');
  return '<span class="grant-status grant-status--' + esc(key) + '">' + esc(app.status) + '</span>';
}

function fact(label, value) {
  return value ? '            <div><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>\n' : '';
}

function slideHtml(app, i, total) {
  // The form's Role answer describes the primary contact: the person the
  // project is for when someone else filed it, otherwise the submitter.
  const by = app.submitted_by + (app.role && !app.for ? ' (' + app.role + ')' : '');
  const forWho = app.for ? app.for + (app.role ? ' (' + app.role + ')' : '') : '';
  const amount = app.awarded !== null
    ? '<p class="grant__amount">' + money(app.awarded) + ' <span>awarded of ' + money(app.amount) + ' requested</span></p>'
    : '<p class="grant__amount">' + money(app.amount) + ' <span>requested</span></p>';
  return '      <section class="grant-slide' + (app.image ? ' grant-slide--image' : '') + '" id="' + esc(app.slug) + '" data-slide aria-labelledby="' + esc(app.slug) + '-title">\n'
    + '        <div class="grant">\n'
    + (app.image
      ? '          <figure class="grant__media"><img src="' + esc(app.image) + '" alt="' + esc(app.image_alt) + '" loading="lazy" /></figure>\n'
      : '')
    + '          <div class="grant__body">\n'
    + '          <p class="grant__eyebrow"><span>Application ' + (i + 1) + ' of ' + total + '</span>'
    + (app.area ? '<span aria-hidden="true">·</span><span>' + esc(app.area) + '</span>' : '') + statusPill(app) + '</p>\n'
    + '          <h2 class="grant__title" id="' + esc(app.slug) + '-title">' + esc(app.title) + '</h2>\n'
    + '          ' + amount + '\n'
    + '          <p class="grant__summary">' + esc(app.summary) + '</p>\n'
    + '          <dl class="grant__facts">\n'
    + fact('Submitted by', by)
    + fact('For', forWho)
    + fact('Needed', app.timetable)
    + fact('Submitted', app.submitted ? shortDate(app.submitted) : '')
    + '          </dl>\n'
    + (app.body
      ? '          <details class="grant__full">\n'
        + '            <summary>Read the full application</summary>\n'
        + '            <div class="prose">\n' + renderMd(app.body, SITE) + '\n            </div>\n'
        + '          </details>\n'
      : '')
    + '          </div>\n'
    + '        </div>\n'
    + '      </section>\n';
}

function overviewHtml(round) {
  const requested = round.apps.reduce(function (s, a) { return s + a.amount; }, 0);
  const awarded = round.apps.reduce(function (s, a) { return s + (a.awarded || 0); }, 0);
  const anyAwarded = round.apps.some(function (a) { return a.awarded !== null; });
  const stat = function (n, label) {
    return '            <div class="grant-stat"><span class="grant-stat__n">' + n + '</span><span class="grant-stat__label">' + esc(label) + '</span></div>\n';
  };
  return '      <section class="grant-slide grant-slide--overview" id="overview" data-slide aria-labelledby="hero-title">\n'
    + '        <div class="grant-overview">\n'
    + '          <p class="grant__eyebrow"><span>' + esc(config.org.abbrev) + ' Grant Program</span></p>\n'
    + '          <h1 id="hero-title" class="grant-overview__title">' + esc(round.title) + '</h1>\n'
    + '          <p class="grant-overview__lede">' + esc(round.blurb) + '</p>\n'
    + '          <div class="grant-stats">\n'
    + stat(String(round.apps.length), round.apps.length === 1 ? 'application' : 'applications')
    + stat(money(requested), 'requested')
    + (anyAwarded ? stat(money(awarded), 'awarded') : '')
    + (round.budget !== null ? stat(money(round.budget), 'budget') : '')
    + '          </div>\n'
    + (round.decision ? '          <p class="grant-overview__decision">' + esc(round.decision) + '</p>\n' : '')
    + '          <ol class="grant-toc">\n'
    + round.apps.map(function (a) {
      return '            <li><a href="#' + esc(a.slug) + '"><span class="grant-toc__title">' + esc(a.title) + '</span>'
        + '<span class="grant-toc__amount">' + money(a.amount) + '</span></a></li>';
    }).join('\n')
    + '\n          </ol>\n'
    + '          <div class="grant-overview__actions">\n'
    + '            <button type="button" class="btn btn--blue" data-present>Present <span aria-hidden="true">⛶</span></button>\n'
    + '            <span class="grant-overview__hint">Arrow keys or a clicker step through applications. Esc exits.</span>\n'
    + '          </div>\n'
    + '        </div>\n'
    + '      </section>\n';
}

// CC-licensed photos need attribution; it lives here, off the slides.
function creditsHtml(round) {
  const credited = round.apps.filter(function (a) { return a.image && a.image_credit; });
  if (!credited.length) return '';
  return '    <p class="grant-credits wrap">Example photos: '
    + credited.map(function (a) {
      const c = esc(a.title) + ', ' + (a.image_credit_url
        ? '<a href="' + esc(a.image_credit_url) + '" target="_blank" rel="noopener">' + esc(a.image_credit) + '</a>'
        : esc(a.image_credit));
      return c;
    }).join('; ') + '.</p>\n';
}

function page(round) {
  return head({
    title: round.title + ' — ' + config.org.name,
    description: round.blurb,
    path: '/grants/' + round.slug,
    headExtra: round.noindex ? '  <meta name="robots" content="noindex, nofollow" />\n' : '',
  })
    + topbar('grants')
    + '\n  <main id="main">\n'
    + '    <p class="wrap grant-back"><a href="/grants"><span aria-hidden="true">←</span> All grant rounds</a></p>\n'
    + '    <div class="grant-deck" data-deck>\n'
    + overviewHtml(round)
    + round.apps.map(function (a, i) { return slideHtml(a, i, round.apps.length); }).join('')
    + '      <div class="grant-deck__bar" aria-hidden="true">\n'
    + '        <span data-counter></span>\n'
    + '        <button type="button" data-exit tabindex="-1">Exit</button>\n'
    + '      </div>\n'
    + '    </div>\n'
    + creditsHtml(round)
    + '  </main>\n\n'
    + footer({ scripts: ['/grants.js'] });
}

/* ---------- index ---------- */
function roundCard(round) {
  const requested = round.apps.reduce(function (t, a) { return t + a.amount; }, 0);
  const awarded = round.apps.filter(function (a) { return a.awarded !== null; });
  const status = awarded.length
    ? money(awarded.reduce(function (t, a) { return t + a.awarded; }, 0)) + ' awarded to ' + awarded.length + ' of ' + round.apps.length + ' projects'
    : round.decision;
  return '          <article class="program-card program-card--link"><a class="program-card__link" href="/grants/' + esc(round.slug) + '">'
    + '<div class="program-card__body"><h3>' + esc(round.title) + '</h3>'
    + '<p><strong>' + round.apps.length + ' applications · ' + money(requested) + ' requested</strong></p>'
    + (status ? '<p>' + esc(status) + '</p>' : '')
    + '<span class="program-card__more">See the applications <span aria-hidden="true">→</span></span>'
    + '</div></a></article>';
}

function indexPage(rounds) {
  const file = join(CONTENT, 'index.md');
  if (!existsSync(file)) fail('missing content/grants/index.md');
  const idx = parseFrontmatter(readFileSync(file, 'utf8'), 'index.md', fail);
  return head({ title: idx.data.title + ' — ' + config.org.name, description: idx.data.blurb, path: '/grants' })
    + topbar('grants')
    + '\n  <main id="main">\n'
    + '    <section class="block block--white" aria-labelledby="grants-title">\n'
    + '      <div class="wrap">\n'
    + '        <p class="kicker kicker--blue">' + esc(config.org.abbrev) + ' Grant Program</p>\n'
    + '        <h1 id="grants-title" class="section-title">' + esc(idx.data.title) + '</h1>\n'
    + '        <p class="lead">' + esc(idx.data.blurb) + '</p>\n'
    + '        <div class="prose">\n' + renderMd(idx.body, SITE) + '\n        </div>\n'
    + '        <p class="jump-links">'
    + '<a href="' + esc(config.links.grantForm) + '" target="_blank" rel="noopener">Apply for a grant <span aria-hidden="true">↗</span></a>'
    + '<a href="/teachers#grants">How grants work</a></p>\n'
    + '      </div>\n'
    + '    </section>\n\n'
    + '    <section class="block block--white grant-rounds" aria-labelledby="rounds-title">\n'
    + '      <div class="wrap">\n'
    + '        <h2 id="rounds-title" class="section-title">Grant rounds</h2>\n'
    + '        <div class="program-cards">\n'
    + rounds.map(roundCard).join('\n')
    + '\n        </div>\n'
    + '      </div>\n'
    + '    </section>\n'
    + '  </main>\n\n'
    + footer();
}

/* ---------- build ---------- */
if (!existsSync(CONTENT)) fail('content dir missing: ' + CONTENT);
const rounds = readdirSync(CONTENT).filter(function (d) { return statSync(join(CONTENT, d)).isDirectory(); }).sort();
mkdirSync(OUT, { recursive: true });
const loaded = [];
for (const dir of rounds) {
  const round = loadRound(dir);
  loaded.push(round);
  writeFileSync(join(OUT, round.slug + '.html'), page(round));
  console.log('build-grants: wrote grants/' + round.slug + '.html (' + round.apps.length + ' applications'
    + (round.noindex ? ', noindex' : '') + ')');
}
// Newest round first. Name folders <year>-<season>; a school year runs fall
// 2026 then spring 2027, so the year alone orders them.
loaded.sort(function (a, b) { return b.slug.localeCompare(a.slug); });
writeFileSync(join(OUT, 'index.html'), indexPage(loaded));
console.log('build-grants: wrote grants/index.html (' + loaded.length + ' round' + (loaded.length === 1 ? '' : 's') + ')');
