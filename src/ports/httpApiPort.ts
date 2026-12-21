/** HttpApiPort: framework-neutral inbound HTTP boundary. */

export interface HttpApiRequest {
  readonly method: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

export interface HttpApiResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface HttpServerHandle {
  readonly port: number;
  close(): Promise<void>;
}

export interface HttpApiPort {
  /** Maps one transport-neutral request to a response; no framework types cross this port. */
  handle(request: HttpApiRequest): Promise<HttpApiResponse>;
  /** Starts the real HTTP listener on `port` (0 picks a free port). */
  start(port: number): Promise<HttpServerHandle>;
}
