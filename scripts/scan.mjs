#!/usr/bin/env node
import { fetchTools } from '../src/mcpClient.mjs';
import { analyze } from '../src/analyzer.mjs';
import { toMarkdown } from '../src/markdown.mjs';

function usage() {
  console.log(`Usage: node scripts/scan.mjs <url> [options]

Options:
  --token=<bearer>         Bearer token for the MCP server
  --min-score=<0-100>      Fail (exit 1) if overall score is below this
  --min-selection=<0-1>    Fail (exit 1) if selection rate is below this
  --fail-on-critical       Fail (exit 1) if any critical issue is found
  --timeout=<ms>           Connect timeout (default 12000)
  --allow-local            Allow http://localhost endpoints (dev/CI)
  --json                   Print the full report as JSON
  --markdown               Print the Markdown report
  --help                   Show this help`);
}

function parseArgs(argv) {
  const opts = {
    url: null,
    token: '',
    minScore: 0,
    minSelection: 0,
    failOnCritical: false,
    timeoutMs: Number(process.env.SCAN_TIMEOUT_MS || 12000),
    allowLocal: process.env.ALLOW_LOCAL === '1',
    format: 'text',
  };
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--json') opts.format = 'json';
    else if (arg === '--markdown') opts.format = 'markdown';
    else if (arg === '--allow-local') opts.allowLocal = true;
    else if (arg === '--fail-on-critical') opts.failOnCritical = true;
    else if (arg.startsWith('--token=')) opts.token = arg.slice('--token='.length);
    else if (arg.startsWith('--min-score=')) opts.minScore = Number(arg.slice('--min-score='.length));
    else if (arg.startsWith('--min-selection=')) opts.minSelection = Number(arg.slice('--min-selection='.length));
    else if (arg.startsWith('--timeout=')) opts.timeoutMs = Number(arg.slice('--timeout='.length));
    else if (!arg.startsWith('--') && !opts.url) opts.url = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  for (const [name, value] of [['min-score', opts.minScore], ['min-selection', opts.minSelection], ['timeout', opts.timeoutMs]]) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid --${name}`);
  }
  return opts;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    usage();
    process.exit(2);
  }
  if (opts.help) {
    usage();
    return;
  }
  if (!opts.url) {
    usage();
    process.exit(2);
  }

  const fetched = await fetchTools(opts.url, opts.token, { allowLocal: opts.allowLocal, timeoutMs: opts.timeoutMs });
  const report = analyze(fetched.tools, {
    serverInfo: fetched.serverInfo,
    transport: fetched.transport,
    url: fetched.url,
  });

  if (opts.format === 'json') {
    console.log(JSON.stringify(report, null, 2));
  } else if (opts.format === 'markdown') {
    console.log(toMarkdown(report));
  } else {
    const s = report.summary;
    console.log(`${report.server.name}${report.server.version ? ` v${report.server.version}` : ''} — score ${s.score}/100 (grade ${s.grade})`);
    console.log(`tools: ${s.toolCount} · tokens: ~${s.tokenEstimate} · issues: ${s.criticalCount} critical, ${s.warningCount} warn, ${s.infoCount} info · selection: ${Math.round(s.selectionRate * 100)}% (${s.selectionHits}/${s.selectionTotal}, ${s.selectionMethod})`);
    console.log(`subscores: ${report.subscores.map((x) => `${x.label} ${x.score}`).join(' · ')}`);
    if (report.topFixes.length) {
      console.log('\nTop fixes:');
      for (const f of report.topFixes) console.log(`  [${f.severity}] ${f.title}`);
    }
  }

  const failures = [];
  if (report.summary.score < opts.minScore) failures.push(`score ${report.summary.score} < ${opts.minScore}`);
  if (report.summary.selectionRate < opts.minSelection) failures.push(`selection ${report.summary.selectionRate} < ${opts.minSelection}`);
  if (opts.failOnCritical && report.summary.criticalCount > 0) failures.push(`${report.summary.criticalCount} critical issue(s)`);
  if (failures.length) {
    console.error(`\nFAIL: ${failures.join('; ')}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exitCode = 2;
});
