const $ = (sel, root = document) => root.querySelector(sel);

const homeEl = $('#home');
const reportEl = $('#report');
const form = $('#scan-form');
const urlInput = $('#url');
const tokenInput = $('#token');
const scanBtn = $('#scan-btn');
const errorEl = $('#scan-error');

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  const append = (c) => {
    if (c === undefined || c === null) return;
    if (Array.isArray(c)) c.forEach(append);
    else if (c instanceof Node) node.appendChild(c);
    else node.appendChild(document.createTextNode(String(c)));
  };
  append(children);
  return node;
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.classList.remove('hidden');
}

function hideError() {
  errorEl.classList.add('hidden');
  errorEl.textContent = '';
}

function showHome() {
  reportEl.classList.add('hidden');
  reportEl.replaceChildren();
  homeEl.classList.remove('hidden');
}

function showReportView() {
  homeEl.classList.add('hidden');
  reportEl.classList.remove('hidden');
}

function gradeClass(grade) {
  return String(grade || 'f').toLowerCase();
}

function ringColor(score) {
  if (score >= 85) return 'var(--good)';
  if (score >= 70) return '#b7e86a';
  if (score >= 55) return 'var(--warn)';
  return 'var(--critical)';
}

function renderReport(report) {
  const id = report.id;
  const s = report.summary;

  const head = el('div', { class: 'report-head' }, [
    el('div', { class: 'report-title' }, [
      el('h2', { text: `${report.server.name}${report.server.version ? ` v${report.server.version}` : ''}` }),
      el('div', { class: 'meta' }, [
        el('span', { text: `Scanned ${new Date(report.generatedAt).toLocaleString()}` }),
        report.server.transport ? el('span', { text: `Transport: ${report.server.transport}` }) : null,
        report.server.url ? el('code', { text: report.server.url }) : null,
      ]),
    ]),
    el('div', { class: 'score-panel' }, [
      el('div', {
        class: 'ring',
        style: `--pct:${s.score};--ring-color:${ringColor(s.score)}`,
      }, [el('div', { class: 'ring-inner', text: String(s.score) })]),
      el('div', { class: 'score-side' }, [
        el('span', { class: 'grade', text: `Grade ${s.grade}` }),
        el('span', { class: 'score-label', text: 'Overall tool quality score' }),
      ]),
    ]),
  ]);

  const stats = el('div', { class: 'stats' }, [
    el('div', { class: 'stat' }, [el('strong', { text: String(s.toolCount) }), el('span', { text: 'tools' })]),
    el('div', { class: 'stat' }, [el('strong', { text: `~${s.tokenEstimate}` }), el('span', { text: 'tokens / request' })]),
    el('div', { class: `stat${s.criticalCount ? ' is-critical' : ''}` }, [el('strong', { text: String(s.criticalCount) }), el('span', { text: 'critical issues' })]),
    el('div', { class: `stat${s.warningCount ? ' is-warn' : ''}` }, [el('strong', { text: String(s.warningCount) }), el('span', { text: 'warnings' })]),
    el('div', { class: `stat${s.selectionRate >= 0.85 ? ' is-good' : ''}` }, [
      el('strong', { text: `${Math.round(s.selectionRate * 100)}%` }),
      el('span', { text: `selection ${s.selectionHits}/${s.selectionTotal}` }),
    ]),
  ]);

  const subscores = el('div', { class: 'subscores' }, report.subscores.map((sub) =>
    el('div', { class: 'subscore' }, [
      el('span', { class: 'label', text: sub.label }),
      el('div', { class: 'bar' }, [el('div', { class: 'bar-fill', style: `width:${sub.score}%` })]),
      el('span', { class: 'val', text: String(sub.score) }),
    ]),
  ));

  const fixes = el('div', { class: 'fixes' }, report.topFixes.length
    ? report.topFixes.map((f) =>
        el('div', { class: `fix sev-${f.severity}` }, [el('strong', { text: f.title }), el('p', { text: f.detail })]),
      )
    : [el('div', { class: 'fix sev-info' }, [el('strong', { text: 'No urgent fixes' }), el('p', { text: 'Nice — the tool catalog looks clean by our heuristics.' })])]);

  const selectionRows = report.selection.intents.map((i) =>
    el('tr', {}, [
      el('td', { class: 'wrap', text: i.query }),
      el('td', {}, [el('code', { text: i.expected })]),
      el('td', {}, [el('code', { text: i.predicted || '—' })]),
      el('td', {}, [el('span', { class: `pill ${i.hit ? 'hit' : 'miss'}`, text: i.hit ? 'hit' : 'miss' })]),
    ]),
  );

  const selectionTable = el('div', { class: 'table-wrap' }, [
    el('table', {}, [
      el('thead', {}, [el('tr', {}, [
        el('th', { text: 'Intent (from tool name)' }),
        el('th', { text: 'Expected' }),
        el('th', { text: 'Predicted' }),
        el('th', { text: 'Result' }),
      ])]),
      el('tbody', {}, selectionRows),
    ]),
  ]);

  const toolCards = report.tools.map((t) => {
    const issues = t.issues.length
      ? t.issues.map((issue) =>
          el('div', { class: 'issue' }, [
            el('span', { class: `sev ${issue.severity}`, text: issue.severity }),
            el('div', {}, [
              el('span', { class: 'rule', text: issue.rule }),
              el('p', { text: issue.message }),
              el('p', { class: 'fixline', text: `Fix: ${issue.fix}` }),
            ]),
          ]),
        )
      : [el('div', { class: 'issue' }, [
          el('span', { class: 'sev info', text: 'clean' }),
          el('div', {}, [el('p', { text: 'No issues found by our checks.' })]),
        ])];

    const body = el('div', { class: 'tool-body' }, [
      el('p', { class: `tool-desc${t.description ? '' : ' empty'}`, text: t.description || 'No description.' }),
      el('div', { class: 'tool-meta' }, [
        el('span', { text: `clarity ${t.subscores.clarity}` }),
        el('span', { text: `schema ${t.subscores.schema}` }),
        el('span', { text: `naming ${t.subscores.naming}` }),
        el('span', { text: `${t.paramCount} params` }),
        el('span', { text: `~${t.tokens} tokens` }),
      ]),
      t.suggestion
        ? el('div', { class: 'suggestion' }, [el('b', { text: 'Suggested description' }), el('span', { text: t.suggestion })])
        : null,
      ...issues,
    ]);

    return el('details', { class: 'tool-card', open: report.tools.length <= 12 || t.score < 55 }, [
      el('summary', { class: 'tool-head' }, [
        el('span', { class: 'tool-name', text: t.name || '(unnamed)' }),
        el('span', { class: `tool-badge ${gradeClass(t.grade)}`, text: `${t.score} · ${t.grade}` }),
        el('span', { class: 'tool-chevron', text: '▾' }),
      ]),
      body,
    ]);
  });

  const actionStatus = el('span', { class: 'note', style: 'margin:0' });
  const setStatus = (msg) => {
    actionStatus.textContent = msg;
    setTimeout(() => { if (actionStatus.textContent === msg) actionStatus.textContent = ''; }, 2500);
  };

  const mdUrl = `/api/report/${encodeURIComponent(id)}.md`;

  const actions = el('div', { class: 'actions' }, [
    el('button', {
      class: 'btn btn-primary', type: 'button',
      onclick: async () => {
        try {
          const text = await (await fetch(mdUrl)).text();
          await navigator.clipboard.writeText(text);
          setStatus('Markdown copied.');
        } catch { setStatus('Copy failed — use Download Markdown.'); }
      },
    }, 'Copy Markdown'),
    el('a', { class: 'btn', href: mdUrl, download: `mcp-report-${id}.md` }, 'Download Markdown'),
    el('button', {
      class: 'btn', type: 'button',
      onclick: () => {
        const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `mcp-report-${id}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
      },
    }, 'Download JSON'),
    el('button', {
      class: 'btn', type: 'button',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(location.href);
          setStatus('Share link copied.');
        } catch { setStatus('Copy failed — copy the URL from the address bar.'); }
      },
    }, 'Copy share link'),
    actionStatus,
  ]);

  const leadStatus = el('span', { class: 'lead-ok hidden' });
  const emailInput = el('input', { type: 'email', placeholder: 'you@company.com', required: true, 'aria-label': 'Email address' });
  const leadForm = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      leadStatus.classList.add('hidden');
      try {
        const res = await fetch('/api/lead', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: emailInput.value.trim(), reportId: id }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error?.message || 'Could not save email');
        emailInput.value = '';
        leadStatus.textContent = 'Got it — we saved your report link and will follow up.';
        leadStatus.classList.remove('hidden');
      } catch (err) {
        leadStatus.textContent = err.message;
        leadStatus.classList.remove('hidden');
      }
    },
  }, [
    emailInput,
    el('button', { class: 'btn btn-primary', type: 'submit' }, 'Email me this report'),
  ]);
  const leadBox = el('div', { class: 'lead-box' }, [
    el('p', { text: 'Want the fix list as a doc, or a heads-up when we ship history & diffs? Leave an email.' }),
    leadForm,
    leadStatus,
  ]);

  const selectionTitle = report.selection.method === 'llm'
    ? `LLM · ${report.selection.model || 'model'}`
    : 'heuristic · name-derived intents';
  const selectionNote = report.selection.method === 'llm'
    ? `Selection test: a real LLM (${report.selection.model}) was asked to pick the best tool for each name-derived intent, compared against the expected tool. Temperature 0, up to 10 intents.`
    : 'Heuristics only: the selection test derives intents from tool names and matches them against names, titles and descriptions. It approximates how an LLM would choose tools, but it is not an LLM. Use it to find vague or overlapping tools, then test with real prompts.';

  reportEl.replaceChildren(
    el('a', { class: 'back-link', href: '/', 'data-link': true, onclick: (e) => { e.preventDefault(); goHome(); } }, '← Scan another server'),
    head,
    stats,
    el('div', { class: 'two-col' }, [
      el('section', { class: 'section', style: 'margin-top:0' }, [
        el('h3', { class: 'section-title' }, ['Score breakdown', el('small', { text: '0–100' })]),
        subscores,
      ]),
      el('section', { class: 'section', style: 'margin-top:0' }, [
        el('h3', { class: 'section-title' }, ['Top fixes', el('small', { text: 'highest impact first' })]),
        fixes,
      ]),
    ]),
    el('section', { class: 'section' }, [
      el('h3', { class: 'section-title' }, ['Selection test', el('small', { text: selectionTitle })]),
      selectionTable,
    ]),
    el('section', { class: 'section' }, [
      el('h3', { class: 'section-title' }, ['Tools', el('small', { text: `${report.tools.length} total` })]),
      el('div', { class: 'tool-list' }, toolCards),
    ]),
    actions,
    leadBox,
    el('p', { class: 'note', text: selectionNote }),
  );
}

function loadingView() {
  return el('div', { class: 'loading' }, [
    el('div', { class: 'spinner' }),
    el('p', { text: 'Loading report…' }),
  ]);
}

function errorView(message) {
  return el('div', {}, [
    el('a', { class: 'back-link', href: '/', onclick: (e) => { e.preventDefault(); goHome(); } }, '← Back to scanner'),
    el('div', { class: 'alert', text: message }),
  ]);
}

async function route() {
  const m = location.pathname.match(/^\/r\/([A-Za-z0-9_-]{2,32})\/?$/);
  if (!m) {
    showHome();
    return;
  }
  showReportView();
  reportEl.replaceChildren(el('a', { class: 'back-link', href: '/', onclick: (e) => { e.preventDefault(); goHome(); } }, '← Scan another server'), loadingView());
  window.scrollTo({ top: 0 });
  try {
    const res = await fetch(`/api/report/${encodeURIComponent(m[1])}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || 'Report not found.');
    renderReport(data.report);
  } catch (err) {
    reportEl.replaceChildren(errorView(err.message));
  }
}

function goHome() {
  history.pushState({}, '', '/');
  showHome();
  window.scrollTo({ top: 0 });
}

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-link]');
  if (!link) return;
  const href = link.getAttribute('href');
  if (!href || !href.startsWith('/') || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  history.pushState({}, '', href);
  route();
});

window.addEventListener('popstate', route);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideError();
  const url = urlInput.value.trim();
  if (!url) return;
  scanBtn.disabled = true;
  scanBtn.textContent = 'Scanning…';
  try {
    const res = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, token: tokenInput.value.trim() || undefined }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || 'Scan failed.');
    tokenInput.value = '';
    history.pushState({}, '', `/r/${data.id}`);
    showReportView();
    renderReport(data.report);
    window.scrollTo({ top: 0 });
  } catch (err) {
    showError(err.message || 'Scan failed.');
  } finally {
    scanBtn.disabled = false;
    scanBtn.textContent = 'Scan server';
  }
});

const waitlistForm = $('#waitlist-form');
const waitlistPlan = $('#waitlist-plan');
const waitlistEmail = $('#waitlist-email');
const waitlistOk = $('#waitlist-ok');

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-waitlist]');
  if (!btn) return;
  waitlistPlan.value = btn.getAttribute('data-waitlist') || 'pro';
  waitlistOk.classList.add('hidden');
  waitlistForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  waitlistEmail.focus({ preventScroll: true });
});

waitlistForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = waitlistEmail.value.trim();
  if (!email) return;
  waitlistOk.classList.add('hidden');
  try {
    const res = await fetch('/api/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, reportId: `waitlist-${waitlistPlan.value}` }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || 'Could not join waitlist.');
    waitlistEmail.value = '';
    waitlistOk.textContent = "You're on the list — we'll email you when Pro opens.";
    waitlistOk.classList.remove('hidden');
  } catch (err) {
    waitlistOk.textContent = err.message;
    waitlistOk.classList.remove('hidden');
  }
});

route();
