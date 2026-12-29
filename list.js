// Draws one table from a section's data.js (books27/data.js and the like).
// Column types: text (default), image (a web address, or a file name inside the column's folder),
// paragraphs (free text; a blank line starts a new paragraph).
function LIST(data) {
  const root = document.getElementById('list');
  const h1 = document.createElement('h1');
  h1.textContent = data.title;
  document.title = data.title + ' · levimain.com';

  const table = document.createElement('table');
  table.className = 'list';
  const head = table.createTHead().insertRow();
  for (const col of data.columns) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = col.label;
    th.className = col.type || 'text';
    head.appendChild(th);
  }

  const body = table.createTBody();
  for (const row of data.rows) {
    const tr = body.insertRow();
    for (const col of data.columns) {
      const td = tr.insertCell();
      const type = col.type || 'text';
      const value = (row[col.key] || '').trim();
      td.className = type + (value ? '' : ' empty');
      if (!value) continue;

      if (type === 'image') {
        const src = /^https?:\/\//.test(value) ? value : (col.folder || '') + value;
        const a = document.createElement('a');
        a.href = src;
        a.target = '_blank';
        a.rel = 'noopener';
        const img = document.createElement('img');
        img.src = src;
        img.alt = data.columns[0] ? String(row[data.columns[0].key] || '') : '';
        img.loading = 'lazy';
        a.appendChild(img);
        td.appendChild(a);
      } else if (type === 'paragraphs') {
        for (const para of value.split(/\n\s*\n/)) {
          const p = document.createElement('p');
          p.textContent = para.replace(/\s*\n\s*/g, ' ');
          td.appendChild(p);
        }
      } else {
        td.textContent = value;
      }
    }
  }

  root.append(h1, table);
}
