/// <reference types="vite/client" />

import type { Buffer } from 'buffer';

declare global {
  var Buffer: typeof Buffer;
}

declare module '*.tlb?raw' {
  const content: string;
  export default content;
}

export {};
