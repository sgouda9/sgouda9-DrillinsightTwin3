import type { PipelineState, RawEnvelope, Review, TelemetryEvent } from './types';

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init });
  const body = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(body.error || 'Request failed (' + response.status + ')');
  return body;
}

export function getPipelineState(): Promise<PipelineState> {
  return jsonRequest<PipelineState>('/api/v1/state');
}

export function getRawEnvelopes(limit = 20): Promise<{ records: RawEnvelope[]; is_simulated: true }> {
  return jsonRequest<{ records: RawEnvelope[]; is_simulated: true }>('/api/v1/raw/latest?limit=' + encodeURIComponent(String(limit)));
}

export function streamPipeline(onTelemetry: (event: TelemetryEvent) => void, onStatus: (connected: boolean) => void): () => void {
  const stream = new EventSource('/api/v1/stream');
  stream.addEventListener('telemetry', (event) => onTelemetry(JSON.parse((event as MessageEvent<string>).data) as TelemetryEvent));
  stream.addEventListener('snapshot', () => onStatus(true));
  stream.onopen = () => onStatus(true);
  stream.onerror = () => onStatus(false);
  return () => stream.close();
}

export function submitAlertReview(alertId: string, decision: string): Promise<{ review: Review }> {
  const outcome = decision === 'maintenance_planned'
    ? { type: 'maintenance_planned', detail: 'Planned maintenance recorded in the simulated demo; not a confirmed work order.' }
    : undefined;
  return jsonRequest('/api/v1/alerts/' + encodeURIComponent(alertId) + '/reviews', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      decision,
      reviewer_id: 'demo-reviewer',
      note: 'Review recorded in simulated demo.',
      ...(outcome ? { outcome } : {}),
    }),
  });
}
