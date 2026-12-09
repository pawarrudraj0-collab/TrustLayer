import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createTrustLayerApiClient } from '@trustlayer/api-client';
import {
  detectModalityFromMime,
  mountTrustLayerApp,
} from '../src/app/mountWebApp.js';
import type { WebAuthController } from '../src/auth/supabaseAuth.js';
import { renderInvestigationWorkspaceHtml } from '../src/views/renderInvestigationWorkspace.js';

const sampleInvestigation = {
  id: '11111111-1111-4111-8111-111111111111',
  organizationId: '22222222-2222-4222-8222-222222222222',
  caseCode: 'TL-000001',
  title: '<script>alert("xss")</script>',
  status: 'open' as const,
  allowExternalInference: false,
  allowThirdPartyProviders: false,
  allowDerivedArtifactRetention: false,
  contractVersion: '1.0.0' as const,
  createdAt: '2026-12-08T00:00:00.000Z',
  updatedAt: '2026-12-08T00:00:00.000Z',
};

test('Signed-out visitors see light-mode Landing Page with Google Auth and zero pre-auth API calls', async () => {
  const landingHtml = renderInvestigationWorkspaceHtml({
    investigations: [],
    selectedInvestigation: null,
    evidenceItems: [],
    findings: [],
    assessment: null,
    userEmail: null,
    isAuthenticated: false,
    authConfigured: true,
    authNotice: {
      tone: 'warning',
      text: 'Account created! Check your email inbox to confirm your address, then sign in.',
    },
  });

  assert.ok(landingHtml.includes('color-scheme: light'));
  assert.ok(
    landingHtml.includes(
      'Check Images, Videos, Audio &amp; Documents for AI and Manipulation Clues.',
    ),
  );
  assert.ok(landingHtml.includes('Personal / Everyday Check'));
  assert.ok(landingHtml.includes('Pro · Recruiter, HR &amp; Vendor Audit'));
  assert.ok(landingHtml.includes('data-action="auth-google"'));
  assert.ok(landingHtml.includes('Continue with Google'));
  assert.ok(landingHtml.includes('Create Account'));
  assert.ok(landingHtml.includes('Check your email inbox'));
  assert.ok(!landingHtml.includes('Audit Trail ('));

  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = (async () => {
    fetchCount += 1;
    return new Response('{}', { status: 401 });
  }) as typeof fetch;

  const fakeRoot = {
    innerHTML: '',
    querySelector: () => null,
    querySelectorAll: () => [],
  } as unknown as HTMLElement;

  const stubAuth: WebAuthController = {
    isConfigured: () => true,
    getAccessToken: async () => null,
    getUserEmail: async () => null,
    signIn: async () => undefined,
    signUp: async () => ({ confirmationRequired: true, message: 'Check email' }),
    signInWithGoogle: async () => undefined,
    signOut: async () => undefined,
    onAuthChange: () => () => undefined,
  };

  try {
    const app = mountTrustLayerApp(
      fakeRoot,
      'http://localhost:4000',
      () => stubAuth.getAccessToken(),
      stubAuth,
    );
    await app.reloadAll();
    assert.equal(fetchCount, 0);
    assert.ok(fakeRoot.innerHTML.includes('Continue with Google'));
    assert.ok(!fakeRoot.innerHTML.includes('TrustLayer API 401'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Everyday Check renders plain-English drop-and-analyze flow and honest boundaries', () => {
  const html = renderInvestigationWorkspaceHtml({
    investigations: [sampleInvestigation],
    selectedInvestigation: {
      ...sampleInvestigation,
      title: 'Suspicious Voice Note',
    },
    evidenceItems: [],
    findings: [
      {
        id: 'f-1',
        investigationId: sampleInvestigation.id,
        runId: 'r-1',
        epistemicLevel: 'OBSERVED_FACT',
        findingCode: 'AUDIO_HEADER_OBSERVED',
        summary: 'WAV PCM stream inspected',
        confidence: 0.92,
        limitations: ['Local header inspection only'],
        payload: {
          transcriptText: 'Verified local transcript snippet',
          language: 'en',
        },
        createdAt: '2026-12-08T00:00:00.000Z',
      },
      {
        id: 'f-2',
        investigationId: sampleInvestigation.id,
        runId: 'r-1',
        epistemicLevel: 'DETECTOR_SIGNAL',
        findingCode: 'REENCODING_CLUE',
        summary: 'Possible re-encoding detected',
        confidence: 0.55,
        limitations: ['Messaging apps also re-encode files'],
        createdAt: '2026-12-08T00:00:00.000Z',
      },
    ],
    assessment: null,
    userEmail: 'everyday@trustlayer.test',
    isAuthenticated: true,
    workspaceMode: 'everyday',
  });

  assert.ok(html.includes('Start a New Check'));
  assert.ok(
    html.includes(
      'Name this check (e.g., Suspicious Video Clip, Candidate Resume, Vendor Invoice)',
    ),
  );
  assert.ok(html.includes('Drop Images, Videos, Audio, or Documents Here'));
  assert.ok(html.includes('Analyze Media'));
  assert.ok(html.includes('Verified File Fact'));
  assert.ok(html.includes('AI &amp; Editing Signal'));
  assert.ok(html.includes('Voice Transcript (en):'));
  assert.ok(html.includes('Verified local transcript snippet'));
  assert.ok(html.includes('What This Check Cannot Guarantee'));
  assert.ok(!html.includes('Audit Trail ('));
});

test('Pro Mode renders Recruiter/Vendor upgrade gate, audit panels, modal, and escapes XSS', () => {
  const lockedHtml = renderInvestigationWorkspaceHtml({
    investigations: [sampleInvestigation],
    selectedInvestigation: sampleInvestigation,
    evidenceItems: [],
    findings: [],
    assessment: null,
    userEmail: 'recruiter@company.test',
    isAuthenticated: true,
    workspaceMode: 'pro',
    proUnlocked: false,
    showProModal: true,
  });

  assert.ok(lockedHtml.includes('Pro Mode · Recruiter, HR &amp; Vendor Audit'));
  assert.ok(lockedHtml.includes('Unlock Pro Preview'));
  assert.ok(lockedHtml.includes('Audit-Grade Multi-File Verification'));

  const unlockedHtml = renderInvestigationWorkspaceHtml({
    investigations: [sampleInvestigation],
    selectedInvestigation: {
      ...sampleInvestigation,
      title: 'Candidate Packet Audit',
    },
    evidenceItems: [],
    findings: [
      {
        id: 'f-1',
        investigationId: sampleInvestigation.id,
        runId: 'r-1',
        epistemicLevel: 'OBSERVED_FACT',
        findingCode: 'IMAGE_CONTAINER_OBSERVED',
        summary: 'PNG inspected',
        confidence: 1,
        limitations: ['Header only'],
        payload: {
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
    userEmail: 'recruiter@company.test',
    isAuthenticated: true,
    workspaceMode: 'pro',
    proUnlocked: true,
  });

  assert.ok(unlockedHtml.includes('data-action="switch-mode"'));
  assert.ok(unlockedHtml.includes('Audit Trail (1)'));
  assert.ok(unlockedHtml.includes('Investigation Timeline (1)'));
  assert.ok(unlockedHtml.includes('Export Compliance Report'));
  assert.ok(unlockedHtml.includes('external:openai'));
  assert.ok(unlockedHtml.includes('filter-finding-class'));
  assert.ok(unlockedHtml.includes('investigation.updated'));
  assert.ok(!unlockedHtml.includes('<script>alert("xss")</script>'));
  assert.ok(
    unlockedHtml.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'),
  );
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

test('Web index.html and public assets provide favicon, SEO, and 1200x630 WhatsApp og:image', () => {
  const webRoot = path.resolve(import.meta.dirname, '..', '..');
  const html = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');
  assert.ok(html.includes('href="/favicon.svg"'));
  assert.ok(html.includes('property="og:image" content="/og-preview.png"'));
  assert.ok(html.includes('property="og:image:width" content="1200"'));
  assert.ok(html.includes('property="og:image:height" content="630"'));
  assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));

  const svg = fs.readFileSync(
    path.join(webRoot, 'public', 'favicon.svg'),
    'utf8',
  );
  assert.ok(svg.includes('<svg'));

  const png = fs.readFileSync(path.join(webRoot, 'public', 'og-preview.png'));
  assert.equal(
    png.subarray(0, 8).toString('hex'),
    '89504e470d0a1a0a',
  );
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
});
