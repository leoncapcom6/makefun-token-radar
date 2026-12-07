// Launch Radar dashboard: renders window.RADAR_DATA (written by main.ts as
// data.js beside this page). No network, no framework: filtering, sorting
// and the per-protocol detail view all run here from the one data file.

const DATA = window.RADAR_DATA;
const rows = DATA.rows;
const stats = DATA.stats;
const maxHigh = Math.max(...rows.map((r) => r.value_high_usd));

const $ = (id) => document.getElementById(id);

function fmtUsd(x) {
  if (x >= 1e9) return `$${(x / 1e9).toFixed(2)}B`;
  if (x >= 1e6) return `$${(x / 1e6).toFixed(1)}M`;
  if (x >= 1e3) return `$${(x / 1e3).toFixed(1)}K`;
  return `$${Math.round(x)}`;
}

function fmtFull(x) {
  return `$${Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

function growthCell(v) {
  if (v === null || v === undefined) return '<span class="down" style="color:var(--muted)">n/a</span>';
  const cls = v >= 0 ? 'up' : 'down';
  return `<span class="${cls}">${v >= 0 ? '+' : ''}${v.toFixed(2)}%</span>`;
}

function renderMasthead() {
  $('mastStats').innerHTML = [
    [stats.board_rows, 'protocols ranked'],
    [stats.watchlist_count, 'watchlist covered'],
    [stats.comp_count, 'tokenised comparables'],
    [stats.as_of, 'snapshot date'],
  ]
    .map(([v, label]) => `<div class="stat"><b>${v}</b><span>${label}</span></div>`)
    .join('');
  $('modelStrip').innerHTML =
    `<b>How the value is worked out.</b> Each protocol's implied value is ` +
    `<span class="formula">TVL &times; category multiple &times; growth &times; tokenless-age premium &times; launch-odds blend</span>. ` +
    `The multiple is the MCAP/TVL of tokenised comparables, shrunk toward the pooled median ` +
    `<b>${stats.global_multiple}&times;</b> (quartile band ${stats.global_low}&times;&ndash;${stats.global_high}&times; over ` +
    `${stats.comp_count} comparables) so thin categories borrow strength instead of inventing precision. ` +
    `${stats.tokenised_set_aside} protocols whose token already trades and ${stats.product_set_aside} wrapped, staked, ` +
    `bridged or versioned products of traded tokens are set aside &mdash; the radar ranks only what has not launched.`;
}

function fillFilters() {
  const cats = [...new Set(rows.map((r) => r.category).filter(Boolean))].sort();
  $('catFilter').innerHTML =
    '<option value="">All categories</option>' + cats.map((c) => `<option>${c}</option>`).join('');
  const chains = [...new Set(rows.flatMap((r) => r.chains))].sort();
  $('chainFilter').innerHTML =
    '<option value="">All chains</option>' + chains.map((c) => `<option>${c}</option>`).join('');
}

function visibleRows() {
  const q = $('q').value.trim().toLowerCase();
  const cat = $('catFilter').value;
  const chain = $('chainFilter').value;
  const watchOnly = $('watchOnly').checked;
  const sort = $('sortBy').value;
  let list = rows.filter(
    (r) =>
      (q === '' || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
      (cat === '' || r.category === cat) &&
      (chain === '' || r.chains.includes(chain)) &&
      (!watchOnly || r.watchlist),
  );
  const key = {
    rank: (r) => -r.implied_value_usd,
    tvl: (r) => -r.tvl_usd,
    odds: (r) => -r.launch_odds,
    growth: (r) => -(r.change_7d ?? -999),
    age: (r) => -(r.age_years ?? -1),
  }[sort];
  list = [...list].sort((a, b) => key(a) - key(b) || a.rank - b.rank);
  return list;
}

function intervalBar(r) {
  const left = (r.value_low_usd / maxHigh) * 100;
  const width = Math.max(1.5, ((r.value_high_usd - r.value_low_usd) / maxHigh) * 100);
  const mark = (r.implied_value_usd / maxHigh) * 100;
  return `<div class="interval"><i style="left:${left}%;width:${width}%"></i><em style="left:${mark}%"></em></div>`;
}

function renderBoard() {
  const list = visibleRows();
  $('rowCount').textContent = `${list.length} of ${rows.length} protocols shown`;
  $('rows').innerHTML = list
    .map(
      (r) => `<tr data-slug="${r.slug}">
        <td class="num">${r.rank}</td>
        <td><span class="pname">${r.name}</span>${r.watchlist ? '<span class="badge">WATCHLIST</span>' : ''}<span class="pslug">${r.slug}</span></td>
        <td>${r.category ?? '—'}</td>
        <td>${r.chains.slice(0, 3).join(', ')}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>
        <td class="num">${fmtUsd(r.tvl_usd)}</td>
        <td class="num">${growthCell(r.change_7d)}</td>
        <td class="num">${r.multiple.toFixed(2)}&times;</td>
        <td class="num">${Math.round(r.launch_odds * 100)}%</td>
        <td class="num"><b>${fmtUsd(r.implied_value_usd)}</b></td>
        <td>${intervalBar(r)}</td>
      </tr>`,
    )
    .join('');
  for (const tr of document.querySelectorAll('#rows tr')) {
    tr.addEventListener('click', () => {
      location.hash = `#/p/${tr.dataset.slug}`;
    });
  }
}

function renderDetail(slug) {
  const r = rows.find((x) => x.slug === slug);
  if (!r) {
    $('detail').innerHTML = '<p>No such protocol on this board.</p>';
    return;
  }
  const working =
    `${fmtFull(r.tvl_usd)} TVL &times; ${r.multiple.toFixed(3)}&times; multiple ` +
    `(band ${r.multiple_low.toFixed(3)}&ndash;${r.multiple_high.toFixed(3)}) &times; growth &amp; age &times; ` +
    `odds blend (launch odds ${Math.round(r.launch_odds * 100)}%) = <b>${fmtFull(r.implied_value_usd)}</b>`;
  $('detail').innerHTML = `<div class="detail-card">
    <h2>${r.name}${r.watchlist ? '<span class="badge">WATCHLIST</span>' : ''}</h2>
    <p class="detail-sub">${r.slug} &middot; ${r.category ?? 'uncategorised'} &middot; live on ${r.chains.join(', ') || 'no chain recorded'} &middot; rank ${r.rank} of ${rows.length}</p>
    <div class="kv">
      <div><b>${fmtFull(r.implied_value_usd)}</b><span>Implied value</span></div>
      <div><b>${fmtFull(r.value_low_usd)} &ndash; ${fmtFull(r.value_high_usd)}</b><span>Value interval</span></div>
      <div><b>${fmtFull(r.tvl_usd)}</b><span>TVL</span></div>
      <div><b>${r.change_7d === null ? 'n/a' : `${r.change_7d.toFixed(2)}%`}</b><span>TVL change, 7 days</span></div>
      <div><b>${r.age_years === null ? 'unknown' : `${r.age_years} yrs`}</b><span>Run with no token recorded</span></div>
      <div><b>${Math.round(r.launch_odds * 100)}%</b><span>Launch odds (model)</span></div>
    </div>
    <h3>How this value is worked out</h3>
    <p class="working">${working}</p>
    <p>The multiple is ${r.category ?? 'the pooled'} category's MCAP/TVL across tokenised comparables, shrunk toward the
    pooled median of ${stats.global_multiple}&times; because the category sample is small. The interval repeats the same
    arithmetic on the multiple's quartile band &mdash; it is the model's honest spread, not a promise.</p>
    <h3>How to farm it</h3>
    <ol class="steps">${r.farm_steps.map((s) => `<li>${s}</li>`).join('')}</ol>
  </div>`;
}

function route() {
  const hash = location.hash || '#/';
  const detail = hash.match(/^#\/p\/(.+)$/);
  const filter = hash.match(/^#\/f\/(.+)$/);
  if (detail) {
    $('boardView').hidden = true;
    $('detailView').hidden = false;
    renderDetail(decodeURIComponent(detail[1]));
    window.scrollTo(0, 0);
    return;
  }
  $('detailView').hidden = true;
  $('boardView').hidden = false;
  if (filter) {
    const cat = decodeURIComponent(filter[1]);
    if ([...$('catFilter').options].some((o) => o.value === cat)) $('catFilter').value = cat;
  }
  renderBoard();
}

for (const id of ['q', 'catFilter', 'chainFilter', 'sortBy', 'watchOnly']) {
  $(id).addEventListener('input', renderBoard);
  $(id).addEventListener('change', renderBoard);
}
window.addEventListener('hashchange', route);

renderMasthead();
fillFilters();
route();
