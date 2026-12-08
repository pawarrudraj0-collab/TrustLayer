import assert from 'node:assert/strict';
import test from 'node:test';
import { createTrustLayerApiClient } from '@trustlayer/api-client';
import { renderInvestigationWorkspaceHtml } from '../src/views/renderInvestigationWorkspace.js';

test('Web workspace renders light-mode auth bar and escapes XSS in investigation titles', () => {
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
    selectedInvestigation: null,
    evidenceItems: [],
    findings: [],
    assessment: null,
    userEmail: 'analyst@trustlayer.test',
    authConfigured: true,
  });

  assert.ok(html.includes('color-scheme: light'));
  assert.ok(html.includes('Signed in as <strong>analyst@trustlayer.test</strong>'));
  assert.ok(!html.includes('<script>alert("xss")</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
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
