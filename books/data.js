// Books. To add one, copy a { ... } block and paste it at the top of rows.
// cover is optional: put the image in books/covers/ and write its file name, e.g. 'red-mars.jpg'.
// thoughts is optional: write between the backticks. A blank line starts a new paragraph.
// Don't type a backtick inside thoughts.
LIST({
  title: 'Books',
  columns: [
    { key: 'title', label: 'Title' },
    { key: 'author', label: 'Author' },
    { key: 'cover', label: 'Cover', type: 'image', folder: 'covers/' },
    { key: 'thoughts', label: 'Thoughts', type: 'paragraphs' },
  ],
  rows: [
    {
      title: 'Red Mars',
      author: 'Kim Stanley Robinson',
      cover: '',
      thoughts: `
Loved John. Don't love Frank right now.

In progress, December 28, 2026.
`,
    },
  ],
});
