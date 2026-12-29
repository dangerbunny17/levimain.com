// Books. To add one, copy a { ... } block and paste it at the top of rows.
// cover is optional: a web address for the image, or put the image in books27/covers/ and write its file name.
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
      cover: 'https://images.penguinrandomhouse.com/cover/9780593358825',
      thoughts: `
Loved John. Don't love Frank right now.

In progress, December 28, 2026.
`,
    },
  ],
});
