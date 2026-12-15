// Vite ?raw imports (tests read content/ files this way; the Workers runtime has no file system).
declare module "*?raw" {
  const text: string;
  export default text;
}

// Vite's import.meta.glob (the readings test reads every content/<lang>/readings/*.md this way).
interface ImportMeta {
  glob(pattern: string, options: { query: "?raw"; import: "default"; eager: true }): Record<string, unknown>;
}
