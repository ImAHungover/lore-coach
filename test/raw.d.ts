// Vite ?raw imports (tests read content/ files this way; the Workers runtime has no file system).
declare module "*?raw" {
  const text: string;
  export default text;
}
