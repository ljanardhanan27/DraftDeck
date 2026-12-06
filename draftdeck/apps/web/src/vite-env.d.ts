/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional Cloudflare Worker base URL, e.g. https://draftdeck-worker.example.workers.dev */
  readonly VITE_WORKER_URL?: string;
}
