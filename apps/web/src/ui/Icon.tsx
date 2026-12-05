const paths = {
  external: 'M13 5h6v6m0-6-9 9m7-1v6H5V7h6',
  radio: 'M5 10a10 10 0 0 1 14 0M8 13a6 6 0 0 1 8 0m-5 3a1.5 1.5 0 0 1 2 0m-1 3h.01',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  ambient: 'M9 4H4v5m11-5h5v5m0 6v5h-5m-6 0H4v-5',
  home: 'M5 9V5h4m6 0h4v4m0 6v4h-4m-6 0H5v-4m4-3h6m-3-3v6',
  orbit: 'M3 14c0 3 4 5 9 5s9-2 9-5m-4-3c2 .7 4 1.8 4 3m-14-3c-2 .7-4 1.8-4 3m9-9v9m-3-6 3-3 3 3',
  north: 'm12 3 6 16-6-3-6 3 6-16Z',
  plane: 'm12 3 2 7 6 4v2l-6-2v4l2 2v1l-4-1-4 1v-1l2-2v-4l-6 2v-2l6-4 2-7Z',
  search: 'M16 16l4 4m-2-9a7 7 0 1 1-14 0 7 7 0 1 1 14 0Z',
  close: 'm6 6 12 12M18 6 6 18',
  info: 'M12 11v6m0-10v1m9 4a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
