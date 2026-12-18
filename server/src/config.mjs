import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SERVER_DIR = path.resolve(__dirname, '..');
export const PROJECT_ROOT = path.resolve(SERVER_DIR, '..');
export const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
export const MODELS_DIR = path.join(SERVER_DIR, 'models');
export const CERTS_DIR = path.join(SERVER_DIR, 'certs');

export const LLM_MODEL = {
  id: 'Qwen3-1.7B-Q4_K_M',
  repo: 'unsloth/Qwen3-1.7B-GGUF',
  filename: 'Qwen3-1.7B-Q4_K_M.gguf',
  url: 'https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf',
  expectedBytes: 1107409472,
  expectedSha256: 'b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897',
};

export const STT_MODEL = {
  id: 'onnx-community/whisper-tiny.en',
  dtype: 'q8',
  localDir: path.join(MODELS_DIR, 'onnx-community', 'whisper-tiny.en'),
};

export function getLlmModelPath() {
  if (process.env.LINGO_MODEL_PATH && process.env.LINGO_MODEL_PATH.trim()) {
    return path.resolve(process.env.LINGO_MODEL_PATH.trim());
  }
  return path.join(MODELS_DIR, LLM_MODEL.filename);
}

export function getLlmModelDisplayName() {
  const customPath = process.env.LINGO_MODEL_PATH?.trim();
  if (customPath) {
    return path.basename(customPath, '.gguf');
  }
  return LLM_MODEL.id;
}

const logicalCores = os.cpus()?.length || 4;
const defaultThreads = Math.min(6, Math.max(2, Math.floor(logicalCores / 2)));

export const CONFIG = {
  port: Number(process.env.PORT || 8787),
  defaultHost: '127.0.0.1',
  lanHost: '0.0.0.0',
  maxChatBodyBytes: 64 * 1024,
  maxSttBodyBytes: 6 * 1024 * 1024,
  maxSttDurationSeconds: 90,
  minSttDurationSeconds: 0.1,
  llmTimeoutMs: Number(process.env.LINGO_LLM_TIMEOUT_MS || 90_000),
  sttTimeoutMs: Number(process.env.LINGO_STT_TIMEOUT_MS || 60_000),
  llmIdleUnloadMs: Number(process.env.LINGO_LLM_IDLE_UNLOAD_MS || 10 * 60 * 1000),
  llmContextSize: Number(process.env.LINGO_CONTEXT_SIZE || 1536),
  llmThreads: Number(process.env.LINGO_THREADS || defaultThreads),
  llmMaxQueueSize: 4,
  sttMaxQueueSize: 3,
  maxHistoryTurns: 10,
};
