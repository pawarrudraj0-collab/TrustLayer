import assert from 'node:assert/strict';
import test from 'node:test';
import { createTrustLayerApiClient } from '@trustlayer/api-client';
import { detectModalityFromMime } from '../src/app/mountWebApp.js';
import { renderInvestigationWorkspaceHtml } from '../src/views/renderInvestigationWorkspace.js';

test('Web workspace renders Bento Grid light-mode UI, audit trail, and escapes XSS', () => {
  const html = renderInvestigationWorkspaceHtml({
    investigations: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        organizationId: '22222222-2222-4222-8222-222222222222',
        caseCode: 'TL-000001',
        title: '<script>alert("xss")</script>',
        status: 'open',
        allowExternalInference: false,
        allowThirdPartyProviders: false,
        allowDerivedArtifactRetention: false,
        contractVersion: '1.0.0',
        createdAt: '2026-12-08T00:00:00.000Z',
        updatedAt: '2026-12-08T00:00:00.000Z',
      },
    ],
    selectedInvestigation: {
      id: '11111111-1111-4111-8111-111111111111',
      organizationId: '22222222-2222-4222-8222-222222222222',
      caseCode: 'TL-000001',
      title: 'Clean Investigation',
      status: 'open',
      allowExternalInference: false,
      allowThirdPartyProviders: false,
      allowDerivedArtifactRetention: false,
      contractVersion: '1.0.0',
      createdAt: '2026-12-08T00:00:00.000Z',
      updatedAt: '2026-12-08T00:00:00.000Z',
    },
    evidenceItems: [],
    findings: [
      {
        id: 'f-1',
        investigationId: '11111111-1111-4111-8111-111111111111',
        runId: 'r-1',
        epistemicLevel: 'OBSERVED_FACT',
        findingCode: 'IMAGE_CONTAINER_OBSERVED',
        summary: 'PNG inspected',
        confidence: 1,
        limitations: ['Header only'],
        payload: {
          transcriptText: 'Verified local transcript snippet',
          language: 'en',
          externalInferenceUsed: true,
          provider: 'external:openai',
        },
        createdAt: '2026-12-08T00:00:00.000Z',
      },
    ],
    timeline: [
      {
        id: 'tl-1',
        timestamp: '2026-12-08T00:00:00.000Z',
        category: 'evidence',
        title: 'Evidence uploaded: sample.png',
        detail: 'image/png',
      },
    ],
    auditEvents: [
      {
        id: 'a-1',
        action: 'investigation.updated',
        metadata: {},
        createdAt: '2026-12-08T00:00:00.000Z',
      },
    ],
    assessment: null,
    userEmail: 'analyst@trustlayer.test',
    authConfigured: true,
  });

  assert.ok(html.includes('color-scheme: light'));
  assert.ok(html.includes('tl-bento'));
  assert.ok(html.includes('Audit Trail (1)'));
  assert.ok(html.includes('Investigation Timeline (1)'));
  assert.ok(html.includes('external:openai'));
  assert.ok(html.includes('filter-finding-class'));
  assert.ok(html.includes('investigation.updated'));
  assert.ok(html.includes('Transcript (en):'));
  assert.ok(html.includes('Verified local transcript snippet'));
  assert.ok(!html.includes('<script>alert("xss")</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
});

test('detectModalityFromMime maps standard MIME types accurately', () => {
  assert.equal(detectModalityFromMime('image/png'), 'image');
  assert.equal(detectModalityFromMime('audio/wav'), 'audio');
  assert.equal(detectModalityFromMime('video/mp4'), 'video');
  assert.equal(detectModalityFromMime('application/pdf'), 'document');
  assert.equal(detectModalityFromMime('text/plain'), 'text');
});

test('API client attaches Bearer token and surfaces HTTP errors cleanly', async () => {
  const originalFetch = globalThis.fetch;
  let capturedAuthHeader: string | null = null;

  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    capturedAuthHeader = headers.get('Authorization');
    return new Response(JSON.stringify({ investigations: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const client = createTrustLayerApiClient({
      baseUrl: 'http://localhost:4000/',
      getAccessToken: async () => 'jwt-sample-token',
    });

    const res = await client.listInvestigations();
    assert.deepEqual(res.investigations, []);
    assert.equal(capturedAuthHeader, 'Bearer jwt-sample-token');

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { message: 'Forbidden' } }), {
        status: 403,
      })) as typeof fetch;

    await assert.rejects(() => client.listInvestigations(), /TrustLayer API 403/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
