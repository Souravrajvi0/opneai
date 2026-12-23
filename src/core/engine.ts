import type {
  AIRequest,
  Endpoint,
  ErrorKind,
  ErrorOptions,
  Fetch,
  HistoryEntry,
  Latency,
  Match,
  Matcher,
  OpneaiOptions,
  MockResponse,
  Responder,
  RuleOptions,
  StreamOptions,
  ToolCall,
} from '../types/index.js';
import { Registry } from './registry.js';
import { assertions } from '../assertions/index.js';
import { redact, redactWire } from '../recording/redaction.js';
import { responseSummary } from './history.js';
import { recordedResponse } from '../recording/recorder.js';
import { seededRandom } from '../simulation/random.js';
import { wait } from '../simulation/latency.js';
import { errorResponse } from '../simulation/errors.js';
import { eventStream } from '../streaming/generator.js';
import { installInterceptor } from '../transport/interceptor.js';
import { openaiAdapter } from '../providers/openai/index.js';
export class Opneai {
  private registry = new Registry();
  private entries: HistoryEntry[] = [];
  private cleanup?: () => void;
  private random: () => number;
  private lag: Latency = { min: 0 };
  private serial = 0;
  private pending = new Set<AbortController>();
  private endpoints: Endpoint[];
  private options: OpneaiOptions;
  readonly assert = assertions(() => this.history());
  readonly openai: {
    chat: { completions: { create: (rule: RuleOptions) => Opneai } };
    responses: { create: (rule: RuleOptions) => Opneai };
  } = {
    chat: {
      completions: {
        create: (rule: RuleOptions) =>
          this.add({
            ...rule,
            match: this.scoped(rule.match, '/chat/completions'),
          }),
      },
    },
    responses: {
      create: (rule: RuleOptions) =>
        this.add({ ...rule, match: this.scoped(rule.match, '/responses') }),
    },
  };
  constructor(options: OpneaiOptions = {}) {
    this.options = {
      ...options,
      endpoints: options.endpoints && [...options.endpoints],
    };
    if (options.mode && !['mock', 'record', 'replay'].includes(options.mode))
      throw new Error('Invalid mode');
    if (
      options.mode === 'record' &&
      (!options.record?.allowLive ||
        typeof options.record.transport !== 'function')
    )
      throw new Error(
        'Recording requires explicit allowLive and a live transport',
      );
    if (
      (options.mode === 'record' || options.mode === 'replay') &&
      !options.fixturesDir
    )
      throw new Error('fixturesDir is required');
    this.random = seededRandom(options.seed);
    this.endpoints = (
      options.endpoints ??
      openaiAdapter.baseURLs.map((baseURL) => ({
        baseURL,
        adapter: openaiAdapter,
      }))
    )
      .map((e) => {
        const url = new URL(e.baseURL);
        if (
          !['http:', 'https:'].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.search ||
          url.hash
        )
          throw new Error(
            'Endpoints require an HTTP(S) base URL without credentials, query or fragment',
          );
        return { ...e, baseURL: url.href.replace(/\/$/, '') };
      })
      .sort((a, b) => b.baseURL.length - a.baseURL.length);
  }
  private scoped(match: Matcher | undefined, endpoint: string): Match {
    return {
      provider: 'openai',
      endpoint,
      predicate: (request) =>
        match === undefined || this.matchRequest(request, match),
    };
  }
  private matchRequest(request: AIRequest, match: Matcher): boolean {
    return matches(request, match);
  }
  private findEndpoint(url: string): Endpoint | undefined {
    const parsed = new URL(url);
    return this.endpoints.find((e) => {
      const base = new URL(e.baseURL);
      return (
        parsed.origin === base.origin &&
        (parsed.pathname === base.pathname ||
          parsed.pathname.startsWith(`${base.pathname.replace(/\/$/, '')}/`))
      );
    });
  }
  private sanitize = (value: unknown): unknown =>
    value === undefined
      ? undefined
      : redact(
          this.options.redact
            ? this.options.redact(redact(value))
            : redact(value),
        );
  add(rule: RuleOptions): this {
    this.registry.add(rule);
    return this;
  }
  reply(match: Matcher, response: Responder): this {
    return this.add({ match, response });
  }
  fallback(response: Responder): this {
    return this.add({ response, priority: -1_000_000 });
  }
  sequence(
    responses: Responder[],
    options: {
      match?: Matcher;
      exhausted?: 'error' | 'repeat-last' | 'cycle';
      priority?: number;
    } = {},
  ): this {
    if (!responses.length) throw new Error('Sequence cannot be empty');
    let index = 0;
    return this.add({
      match: options.match,
      priority: options.priority,
      response: (request) => {
        let next = index++;
        if (next >= responses.length) {
          if (options.exhausted === 'repeat-last') next = responses.length - 1;
          else if (options.exhausted === 'cycle') next %= responses.length;
          else throw new Error('opneai sequence exhausted');
        }
        const value = responses[next]!;
        return typeof value === 'function' ? value(request) : value;
      },
    });
  }
  stream(response: MockResponse & StreamOptions, match: Matcher = {}): this {
    const { chunkSize, delay, timeToFirstToken, interruptAfter, ...rest } =
      response;
    return this.reply(match, {
      ...rest,
      stream: {
        ...response.stream,
        chunkSize,
        delay,
        timeToFirstToken,
        interruptAfter,
      },
    });
  }
  toolCall(tool: ToolCall | ToolCall[], match: Matcher = {}): this {
    return this.reply(match, {
      toolCalls: Array.isArray(tool) ? tool : [tool],
    });
  }
  error(
    kind: ErrorKind,
    options: ErrorOptions & { match?: Matcher; times?: number } = {},
  ): this {
    if (
      options.probability !== undefined &&
      (options.probability < 0 ||
        options.probability > 1 ||
        !Number.isFinite(options.probability))
    )
      throw new Error('probability must be between 0 and 1');
    return this.add({
      match: options.match,
      times: options.times,
      response: { error: kind, errorOptions: options },
    });
  }
  latency(value: number | Latency): this {
    const lag = typeof value === 'number' ? { min: value, max: value } : value;
    if (
      !Number.isFinite(lag.min) ||
      lag.min < 0 ||
      (lag.max !== undefined &&
        (!Number.isFinite(lag.max) || lag.max < lag.min))
    )
      throw new Error('Invalid latency range');
    this.lag = { ...lag };
    return this;
  }
  start(): this {
    if (!this.cleanup)
      this.cleanup = installInterceptor(
        this,
        (url) => !!this.findEndpoint(url),
        this.fetch,
      );
    return this;
  }
  /** Configured provider base URLs. Used by the local mock server. */
  bases(): string[] {
    return this.endpoints.map((endpoint) => endpoint.baseURL);
  }
  stop(): void {
    this.cleanup?.();
    this.cleanup = undefined;
    for (const controller of this.pending)
      controller.abort(new DOMException('opneai stopped', 'AbortError'));
    this.pending.clear();
  }
  history(): HistoryEntry[] {
    return structuredClone(this.entries);
  }
  lastRequest(): HistoryEntry | undefined {
    return this.history().at(-1);
  }
  callCount(): number {
    return this.entries.length;
  }
  clearHistory(): void {
    this.entries = [];
  }
  reset(): void {
    this.stop();
    this.registry.clear();
    this.clearHistory();
    this.random = seededRandom(this.options.seed);
    this.lag = { min: 0 };
    this.serial = 0;
  }
  readonly fetch: Fetch = async (input, init) => {
    const request = new Request(input, init);
    const endpoint = this.findEndpoint(request.url);
    if (!endpoint)
      throw new Error(
        'opneai isolated transport refuses unconfigured endpoints',
      );
    const start = performance.now();
    const controller = new AbortController();
    this.pending.add(controller);
    const signal = AbortSignal.any([request.signal, controller.signal]);
    let data: AIRequest | undefined;
    let entry: HistoryEntry | undefined;
    try {
      signal.throwIfAborted();
      let body: Record<string, unknown>;
      try {
        const parsed: unknown =
          request.method === 'POST' ? await request.clone().json() : {};
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
          throw new Error('Expected object');
        body = parsed as Record<string, unknown>;
      } catch {
        throw new Error('opneai expects a JSON request object');
      }
      data = endpoint.adapter.parse(request, body, endpoint.baseURL);
      entry = {
        ...(this.sanitize(data) as AIRequest),
        timestamp: new Date().toISOString(),
        duration: 0,
        status: 0,
        unmatched: false,
      };
      this.entries.push(entry);
      const rule = this.registry.take(data);
      entry.rule = rule?.id;
      let response: Response;
      if (request.method !== 'POST') {
        entry.unmatched = true;
        response = Response.json(
          {
            error: {
              message: 'opneai supports POST inference requests only',
            },
          },
          { status: 405 },
        );
      } else if (
        this.options.mode === 'record' ||
        this.options.mode === 'replay'
      ) {
        try {
          response = await recordedResponse(
            new Request(request, { signal }),
            data,
            this.options,
            this.sanitize,
            (fixture) => {
              const summary = responseSummary(fixture.response.body);
              entry!.response =
                typeof summary.response === 'string'
                  ? redactWire(summary.response, this.sanitize)
                  : this.sanitize(summary.response);
              entry!.usage = this.sanitize(summary.usage);
            },
          );
        } catch (error) {
          entry.unmatched = true;
          throw error;
        }
      } else if (!rule) {
        entry.unmatched = true;
        response = Response.json(
          {
            error: {
              message: 'opneai: no matching rule; live requests are disabled',
              type: 'opneai_unmatched',
            },
          },
          { status: 501 },
        );
      } else {
        await wait(
          this.lag.min +
            this.random() * ((this.lag.max ?? this.lag.min) - this.lag.min),
          signal,
        );
        const value =
          typeof rule.response === 'function'
            ? await rule.response(data)
            : rule.response;
        const result: MockResponse =
          typeof value === 'string' ? { content: value } : value;
        signal.throwIfAborted();
        if (
          result.error &&
          this.random() < (result.errorOptions?.probability ?? 1)
        ) {
          if (result.error === 'timeout') {
            await wait(result.errorOptions?.timeoutMs ?? 100, signal);
            throw new DOMException('Simulated request timeout', 'TimeoutError');
          }
          if (result.error === 'network' || result.error === 'connection_reset')
            throw new TypeError(`Simulated ${result.error}`, {
              cause: Object.assign(new Error('Connection failed'), {
                code:
                  result.error === 'connection_reset'
                    ? 'ECONNRESET'
                    : 'ENETUNREACH',
              }),
            });
          response = errorResponse(
            result.error,
            result.errorOptions,
            data.provider,
          );
        } else {
          const wire = endpoint.adapter.render(
            data,
            result,
            `opneai_${++this.serial}`,
          );
          entry.response = this.sanitize(wire.body);
          entry.usage = this.sanitize(
            wire.body.usage ?? wire.body.usageMetadata,
          );
          const streaming =
            body.stream === true ||
            data.endpoint.includes(':streamGenerateContent');
          if (streaming && !wire.events)
            throw new Error(
              'Adapter does not provide streaming for this response',
            );
          const status = result.status ?? 200;
          const headers = {
            'content-type': streaming
              ? 'text/event-stream; charset=utf-8'
              : 'application/json',
            ...result.headers,
          };
          response = new Response(
            [204, 205, 304].includes(status)
              ? null
              : streaming
                ? eventStream(wire.events!, result.stream, signal)
                : JSON.stringify(wire.body),
            { status, headers },
          );
        }
      }
      entry.status = response.status;
      if (
        entry.response === undefined &&
        !response.headers.get('content-type')?.includes('text/event-stream')
      ) {
        const raw = await response.clone().text();
        try {
          entry.response = this.sanitize(JSON.parse(raw));
        } catch {
          entry.response = this.sanitize(raw);
        }
      }
      return this.trackBody(response, controller, entry, start);
    } catch (error) {
      if (entry) {
        entry.error = String(
          this.sanitize(error instanceof Error ? error.message : String(error)),
        );
        entry.duration = performance.now() - start;
      }
      this.pending.delete(controller);
      throw error;
    }
  };
  private trackBody(
    response: Response,
    controller: AbortController,
    entry: HistoryEntry,
    start: number,
  ): Response {
    entry.duration = performance.now() - start;
    const reader = response.body?.getReader();
    if (!reader) {
      this.pending.delete(controller);
      return response;
    }
    const finish = () => {
      entry.duration = performance.now() - start;
      this.pending.delete(controller);
    };
    const body = new ReadableStream<Uint8Array>(
      {
        async pull(output) {
          try {
            const value = await reader.read();
            if (value.done) {
              finish();
              output.close();
            } else output.enqueue(value.value);
          } catch (error) {
            finish();
            entry.error = 'Response stream failed';
            output.error(error);
          }
        },
        cancel(reason) {
          finish();
          return reader.cancel(reason);
        },
      },
      { highWaterMark: 0 },
    );
    return new Response(body, {
      status: response.status,
      headers: response.headers,
      statusText: response.statusText,
    });
  }
}
import { matches } from './matcher.js';
export function createOpneai(options: OpneaiOptions = {}): Opneai {
  return new Opneai(options);
}
