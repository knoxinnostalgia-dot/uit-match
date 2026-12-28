const paths = {
  discover: 'M12 2.7a9.3 9.3 0 1 0 .001 18.6A9.3 9.3 0 1 0 12 2.7Zm4.3 5-2.6 6-6 2.6 2.6-6 6-2.6Z',
  likes: 'M12 20.4 4 12.8C-2.7 6 6.3-.9 12 6.3 17.7-.9 26.7 6 20 12.8L12 20.4Z',
  matches: 'M5.4 17.4C-1 11 4 3.3 12 3.3c5.3 0 9.5 3.7 9.5 8.2 0 5.5-5.4 9.3-11.8 7.9l-6 1.6 1.7-3.6ZM8 10h8M8 13.5h5',
  time: 'M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM8 2.5v5m8-5v5M3 10h18m-13 4h2m4 0h2m-8 3h2',
  profile: 'M12 3a4.2 4.2 0 1 0 .01 8.4A4.2 4.2 0 0 0 12 3ZM4.3 20c0-8 15.4-8 15.4 0-3.4 1.9-12 1.9-15.4 0Z',
  filter: 'M3 7h4m5 0h9M3 17h9m5 0h4M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  spark: 'M10.2 3q.9 8.2 8.2 9.2-7.3 1-8.2 9.2-1-8.2-8.2-9.2Q9.2 11.2 10.2 3ZM19 2v5m-2.5-2.5h5',
  safety: 'M12 2 21 6v5q0 7-9 11-9-4-9-11V6l9-4Zm-4 10 3 3 5-6',
  leave: 'M10 3H6Q3 3 3 6v12q0 3 3 3h4m-1-9h12m-5-5 5 5-5 5',
};
export default function Glyph({ name, size = 21 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
