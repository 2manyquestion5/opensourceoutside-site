{
  const EMAIL = 'hello@opensourceoutside.org';

  for (const a of document.querySelectorAll('[data-mail]')) {
    const subject = encodeURIComponent(a.dataset.mail);
    a.href = 'mailto:' + EMAIL + '?subject=' + subject;
  }
  for (const el of document.querySelectorAll('[data-email-text]')) {
    el.textContent = EMAIL;
    el.href = 'mailto:' + EMAIL;
  }

  const root = document.documentElement;
  const btn = document.getElementById('theme');
  let saved = null;
  try { saved = localStorage.getItem('oso-theme'); } catch (e) {}
  if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
  btn.addEventListener('click', () => {
    const cur = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = cur === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('oso-theme', next); } catch (e) {}
  });

  const svg = document.getElementById('city');
  const W = 1400, H = 640;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const cols = [], rows = [];
  for (let x = 0; x < W; x += 60 + rnd() * 70) cols.push(x);
  for (let y = 0; y < H; y += 50 + rnd() * 60) rows.push(y);
  let out = '';
  for (let i = 0; i < cols.length - 1; i++) {
    for (let j = 0; j < rows.length - 1; j++) {
      const x = cols[i] + 7, y = rows[j] + 7, w = cols[i + 1] - cols[i] - 14, h = rows[j + 1] - rows[j] - 14;
      if (w < 10 || h < 10) continue;
      const lit = x > 1000 && x < 1240 && y > 300 && y < 520;
      if (lit) out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="var(--green-soft)" stroke="var(--green)" stroke-width="1.5"/>`;
      else if (rnd() > .15) out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="var(--block)" stroke="var(--street)" stroke-width="1" ${rnd() > .7 ? 'stroke-dasharray="5 5"' : ''}/>`;
    }
  }
  svg.innerHTML = out;
}
