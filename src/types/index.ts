export type Body = Record<string, any>;
export type Fetch = typeof globalThis.fetch;
export interface AIRequest {
  provider: string;
  endpoint: string;
  url: string;
  model: string;
  prompt: string;
  messages: unknown[];
  body: Body;
  headers: Record<string, string>;
}
export interface Match {
  prompt?: string | RegExp;
  model?: string | RegExp;
  provider?: string;
  endpoint?: string;
  messages?: unknown[];
  body?: Body;
  predicate?: (request: AIRequest) => boolean;
}
export type Matcher =
  string | RegExp | Match | ((request: AIRequest) => boolean);
export interface ToolCall {
  name: string;
  arguments: unknown;
  id?: string;
}
export interface StreamOptions {
  chunkSize?: number;
  delay?: number;
  timeToFirstToken?: number;
  interruptAfter?: number;
}
export type ErrorKind =
  | 'rate_limit'
  | 'timeout'
  | 'authentication'
  | 'forbidden'
  | 'not_found'
  | 'server_error'
  | 'unavailable'
  | 'context_length_exceeded'
  | 'network'
  | 'connection_reset';
export interface ErrorOptions {
  status?: number;
  message?: string;
  headers?: Record<string, string>;
  probability?: number;
  timeoutMs?: number;
}
export interface MockResponse {
  content?: string;
  json?: unknown;
  toolCalls?: ToolCall[];
  usage?: { inputTokens: number; outputTokens: number };
  stream?: StreamOptions;
  error?: ErrorKind;
  errorOptions?: ErrorOptions;
  status?: number;
  headers?: Record<string, string>;
  raw?: unknown;
}
export type Reply = string | MockResponse;
export type Responder =
  Reply | ((request: AIRequest) => Reply | Promise<Reply>);
export interface RuleOptions {
  match?: Matcher;
  response: Responder;
  priority?: number;
  times?: number;
  id?: string;
}
export interface Rule {
  id: string;
  match: Matcher;
  response: Responder;
  priority: number;
  remaining: number;
  order: number;
}
export interface HistoryEntry extends AIRequest {
  timestamp: string;
  duration: number;
  status: number;
  response?: unknown;
  usage?: unknown;
  rule?: string;
  unmatched: boolean;
  error?: string;
}
export interface Latency {
  min: number;
  max?: number;
}
export interface WireResponse {
  body: Body;
  events?: string[];
}
export interface ProviderAdapter {
  id: string;
  baseURLs: string[];
  parse(request: Request, body: Body, baseURL: string): AIRequest;
  render(request: AIRequest, response: MockResponse, id: string): WireResponse;
}
export interface Endpoint {
  baseURL: string;
  adapter: ProviderAdapter;
}
export interface Fixture {
  version: 1;
  key: string;
  request: unknown;
  response: {
    status: number;
    headers: Record<string, string>;
    body: string;
    chunks?: { text: string; delay: number }[];
  };
}
export interface OpneaiOptions {
  mode?: 'mock' | 'record' | 'replay';
  endpoints?: Endpoint[];
  seed?: number;
  fixturesDir?: string;
  matchingFields?: ('provider' | 'endpoint' | 'model' | 'body')[];
  redact?: (value: unknown) => unknown;
  record?: { transport: Fetch; allowLive: true };
}
