/// <reference types="vite/client" />

declare module '*.ogg?inline' {
  const src: string;
  export default src;
}

declare module '*.webp?inline' {
  const src: string;
  export default src;
}
