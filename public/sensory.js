function sensoryHtml(profile, reviews, target) {
  if (!profile) return '';
  const labels = {
    appearance: 'Aussehen',
    aroma: 'Aroma',
    flavor: 'Geschmack',
    mouthfeel: 'Mundgefühl',
    overall: 'Gesamteindruck',
  };
  const fmt = (n) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  const metrics = profile.metrics;
  const point = (i, radius) => {
    const theta = (i * 2 * Math.PI) / metrics.length;
    return [185 + Math.sin(theta) * radius, 140 - Math.cos(theta) * radius];
  };
  const polygon = (fn) =>
    metrics.map((m, i) => point(i, 100 * fn(m)).join(',')).join(' ');
  const own = metrics[0].own !== null;
  function terms(key, title) {
    const freq = new Map();
    for (const row of reviews) {
      const words = new Set(
        (row.notes?.[key] || '')
          .toLocaleLowerCase('de')
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter(Boolean),
      );
      for (const word of words) freq.set(word, (freq.get(word) || 0) + 1);
    }
    if (!freq.size) return '';
    return `<p><b>${title}</b><br>${[...freq]
      .sort((a, b) => b[1] - a[1])
      .map(([word, n]) => esc(word) + ' (' + n + ')')
      .join(' · ')}</p>`;
  }
  const words = (s) =>
    s
      .toLocaleLowerCase('de')
      .split(/[,;]/)
      .map((w) => w.trim())
      .filter(Boolean);
  const noted = new Set(
    reviews.flatMap((r) => words(r.notes?.descriptors || '')),
  );
  const goals = words(target || '').map(
    (w) => esc(w) + (noted.has(w) ? ' ✓ genannt' : ' · nicht genannt'),
  );
  return `<section class="sensory">
  <div class="kicker">Sensorik · n = ${profile.count}</div>
  <svg viewBox="-12 -10 394 285" aria-hidden="true">
  ${[0.25, 0.5, 0.75, 1].map((f) => `<polygon points="${polygon(() => f)}" fill="none" stroke="var(--line-dark)"/>`).join('')}
  ${metrics
    .map((m, i) => {
      const [x, y] = point(i, 137);
      return `<line x1="185" y1="140" x2="${point(i, 100)[0]}" y2="${point(i, 100)[1]}" stroke="var(--line)"/><text x="${x}" y="${y + 5}" font-size="12" text-anchor="middle" fill="var(--green)">${labels[m.key]}</text>`;
    })
    .join('')}
  <polygon points="${polygon((m) => m.mean / m.max)}" fill="#1f56463b" stroke="var(--green)" stroke-width="2"/>
  ${own ? `<polygon points="${polygon((m) => m.own / m.max)}" fill="none" stroke="var(--copper)" stroke-width="3" stroke-dasharray="6 4"/>` : ''}
  </svg>
  <div class="small">Durchgezogen · Mittelwert aller Bewertungen${own ? '<br>Gestrichelt · deine Bewertung' : ''}<br>Jeder Ring entspricht 25 % des möglichen Werts.</div>
  <table><thead><tr><th>Merkmal</th><th>Ø</th><th>Median</th>${own ? '<th>Du</th>' : ''}<th>σ</th></tr></thead>
  <tbody>${metrics.map((m) => `<tr><th>${labels[m.key]}</th><td>${fmt(m.mean)}/${m.max}</td><td>${fmt(m.median)}</td>${own ? `<td>${fmt(m.own)}</td>` : ''}<td>${m.deviation === null ? '–' : fmt(m.deviation)}</td></tr>`).join('')}</tbody></table>
  ${profile.count > 1 ? `<details><summary>Punkteverteilung pro Merkmal</summary><dl>${metrics.map(m=>`<dt>${labels[m.key]}</dt><dd>${m.distribution.filter(v=>v.count>0).map(v=>`${v.score} Punkte: ${v.count} Bewertung(en)`).join(' · ')}</dd>`).join('')}</dl></details>` : '<p class="small">Eine Einzelbewertung erlaubt keine Aussage über Streuung oder Qualitätsentwicklung.</p>'}
  <div class="small">σ zeigt die Streuung in Punkten ab zwei Bewertungen.</div>
  ${goals.length ? `<p><b>Stilziel des Brauers</b><br>${goals.join('<br>')}</p><div class="small">Abgleich nach Wortlaut. Nicht genannte Aromen können trotzdem vorhanden sein.</div>` : ''}
  ${terms('descriptors', 'Aromen · Nennungen')}${terms('faults', 'Vermutete Bierfehler · Nennungen')}
  </section>`;
}

function historyHtml(rows) {
  if (!rows?.length) return '';
  return `<section class="sensory"><div class="kicker">Deine Rezeptreihe</div>
 <table><thead><tr><th>Sud</th><th>Brautag</th><th>n</th><th>Ø / 50</th></tr></thead>
 <tbody>${rows.map((b) => `<tr><th>${esc(b.name)}</th><td>${esc(b.brewDate || '–')}</td><td>${b.n}</td><td>${b.avg === null ? '–' : b.avg.toFixed(1).replace('.', ',')}</td></tr>`).join('')}</tbody></table></section>`;
}
