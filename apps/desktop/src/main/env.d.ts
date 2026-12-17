/** electron-vite copies `?asset` imports next to the bundle and resolves them to a file path. */
declare module '*?asset' {
  const path: string;
  export default path;
}
